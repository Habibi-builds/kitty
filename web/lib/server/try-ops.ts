/**
 * Server side of "Try a 3-minute circle".
 *
 * The server only ever signs for its own three accounts: the try organizer
 * (creates circles, pays out rounds) and Helper A and Helper B (join and pay).
 * It never signs anything for the visitor.
 *
 * There is no database. Everything is read back from the chain:
 * - which circles are try circles (organizer + helper seats, see lib/try.ts),
 * - when each was created (the circle_created event's ledger time),
 * and the visitor's skip choice travels in a signed link token.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { Asset, BASE_FEE, Operation, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Client } from "@kitty/client";
import { config } from "@/lib/config";
import { readAccount } from "@/lib/account";
import type { CircleView } from "@/lib/kitty";
import { readCircle } from "@/lib/kitty-read";
import { readyToPayOut } from "@/lib/circle-state";
import { isTryCircle, SKIP_ROUND, SKIPPER } from "@/lib/try";
import { runCircleAction, ActionError } from "@/lib/actions";
import { helperAKey, helperBKey, issuerKey, organizerKey, serially, signerFor } from "./keys";

/* ---------- the link token that remembers the skip choice ---------- */

function tokenSecret(): string | null {
  const s = process.env.KITTY_TRY_TOKEN_SECRET;
  return s && s.length >= 16 ? s : null;
}

function signature(circleId: number, skip: boolean, secret: string): string {
  return createHmac("sha256", secret).update(`kitty-try:${circleId}:${skip ? 1 : 0}`).digest("base64url").slice(0, 22);
}

export function makeToken(circleId: number, skip: boolean): string {
  const secret = tokenSecret();
  if (!secret) throw new Error("token secret missing");
  return `${skip ? 1 : 0}.${signature(circleId, skip, secret)}`;
}

/** True only for a genuine "skip" token for this circle. Anything else means "everyone pays". */
export function tokenSaysSkip(circleId: number, token: unknown): boolean {
  const secret = tokenSecret();
  if (!secret || typeof token !== "string" || !/^[01]\.[A-Za-z0-9_-]{22}$/.test(token)) return false;
  const skip = token[0] === "1";
  const expected = Buffer.from(signature(circleId, skip, secret));
  const given = Buffer.from(token.slice(2));
  return skip && expected.length === given.length && timingSafeEqual(expected, given);
}

/* ---------- the server's accounts ---------- */

export interface TryKeys {
  organizer: NonNullable<ReturnType<typeof organizerKey>>;
  helpers: [NonNullable<ReturnType<typeof helperAKey>>, NonNullable<ReturnType<typeof helperBKey>>];
}

export function tryKeys(): TryKeys | null {
  const organizer = organizerKey();
  const a = helperAKey();
  const b = helperBKey();
  if (!organizer || !a || !b || !tokenSecret()) return null;
  return { organizer, helpers: [a, b] };
}

/* ---------- recent try circles, read from the chain ---------- */

export interface RecentTryCircle {
  circle: CircleView;
  /** Unix seconds of the ledger that created it. */
  createdAt: number;
}

const server = () => new rpc.Server(config.rpcUrl);

/**
 * Try circles created in roughly the last `seconds` (ledgers close about every 5 s).
 * Read from circle_created events, newest first.
 */
export async function recentTryCircles(seconds: number): Promise<RecentTryCircle[]> {
  const rpcServer = server();
  const latest = await rpcServer.getLatestLedger();
  const startLedger = Math.max(1, latest.sequence - Math.ceil(seconds / 5) - 12);
  const topic = xdr.ScVal.scvSymbol("circle_created").toXDR("base64");

  const created: { id: number; createdAt: number }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const res = await rpcServer.getEvents(
      cursor
        ? { filters: [{ type: "contract", contractIds: [config.kittyContractId], topics: [[topic, "*"]] }], cursor, limit: 100 }
        : { filters: [{ type: "contract", contractIds: [config.kittyContractId], topics: [[topic, "*"]] }], startLedger, limit: 100 },
    );
    for (const ev of res.events) {
      try {
        const value = scValToNative(ev.value) as { organizer?: string };
        if (value.organizer !== config.try.organizer) continue;
        created.push({ id: Number(scValToNative(ev.topic[1])), createdAt: Math.floor(Date.parse(ev.ledgerClosedAt) / 1000) });
      } catch {
        /* not an event we understand */
      }
    }
    if (res.events.length < 100) break;
    cursor = res.cursor;
  }

  const circles = await Promise.all(
    created.map(async ({ id, createdAt }) => {
      try {
        const circle = await readCircle(id);
        return isTryCircle(circle) ? { circle, createdAt } : null;
      } catch {
        return null;
      }
    }),
  );
  return circles.filter((x): x is RecentTryCircle => !!x).sort((x, y) => y.createdAt - x.createdAt);
}

/** Unfinished: still forming with the helpers waiting, or running. */
export const isOpen = (c: CircleView) => c.status === "Forming" || c.status === "Active";

/* ---------- keeping the helpers funded ---------- */

const UNIT = BigInt(10) ** BigInt(config.token.decimals);
/** What one try circle can need from a helper: a deposit plus three rounds. */
export const PER_CIRCLE_KUSD = 400;

/**
 * Send helpers more KUSD from the issuer when they hold less than `belowKusd`.
 * One transaction with at most two payments, sent through Stellar RPC (which
 * answers at once) and confirmed by polling. Returns true if it sent one.
 */
export async function topUpHelpers(belowKusd: number): Promise<boolean> {
  const low: string[] = [];
  for (const address of [config.try.helperA, config.try.helperB]) {
    const acct = await readAccount(address);
    if (acct.kusd !== null && acct.kusd < BigInt(belowKusd) * UNIT) low.push(address);
  }
  if (low.length === 0) return false;
  const issuer = issuerKey();
  if (!issuer) throw new Error("issuer key missing");
  await serially(issuer.publicKey(), async () => {
    const rpcServer = server();
    const source = await rpcServer.getAccount(issuer.publicKey());
    const builder = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase });
    for (const destination of low) {
      builder.addOperation(
        Operation.payment({
          destination,
          asset: new Asset(config.token.code, config.token.issuer),
          amount: String(config.try.helperTopUpKusd),
        }),
      );
    }
    const tx = builder.setTimeout(60).build();
    tx.sign(issuer);
    let sent = await rpcServer.sendTransaction(tx);
    for (let i = 0; i < 5 && sent.status === "TRY_AGAIN_LATER"; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      sent = await rpcServer.sendTransaction(tx);
    }
    if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`top-up not accepted: ${sent.status}`);
    const final = await rpcServer.pollTransaction(sent.hash, { attempts: 15 });
    if (final.status !== "SUCCESS") throw new Error(`top-up ended as ${final.status}`);
  });
  return true;
}

/* ---------- creating a circle ---------- */

export async function createTryCircle(keys: TryKeys, visitor: string): Promise<number> {
  const org = keys.organizer;
  return serially(org.publicKey(), async () => {
    const kitty = new Client({
      contractId: config.kittyContractId,
      networkPassphrase: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
      publicKey: org.publicKey(),
      signTransaction: async (x) => ({ signedTxXdr: await signerFor(org)(x), signerAddress: org.publicKey() }),
    });
    const tx = await kitty.create_circle({
      organizer: org.publicKey(),
      token: config.token.contractId,
      contribution: config.try.contribution,
      members: [visitor, config.try.helperA, config.try.helperB],
      round_secs: BigInt(config.try.roundSecs),
      grace_secs: BigInt(config.try.graceSecs),
      turn_fee_bps: [...config.try.feesBps],
    });
    const outcome = tx.result;
    if (outcome.isErr()) throw new Error(`create_circle refused: ${outcome.unwrapErr().message}`);
    const sent = await tx.signAndSend();
    const result = sent.result;
    if (result.isErr()) throw new Error("create_circle failed");
    return Number(result.unwrap());
  });
}

/* ---------- one step of helper work ---------- */

export type TickResult = { did: string | null; more: boolean };

async function act(
  action: "join" | "leave" | "contribute" | "settle",
  circleId: number,
  kp: TryKeys["organizer"],
): Promise<void> {
  await serially(kp.publicKey(), () =>
    runCircleAction({ action, circleId, address: kp.publicKey(), sign: signerFor(kp) }),
  );
}

/**
 * Do the one thing that's due in this try circle, if anything: a helper joins,
 * a helper pays, or the round is paid out. Safe to call repeatedly; one
 * transaction per call keeps each request short.
 */
export async function tick(keys: TryKeys, circle: CircleView, skip: boolean): Promise<TickResult> {
  const [a, b] = keys.helpers;
  const helpers = [
    { seat: 1, kp: a, name: "Helper A" },
    { seat: 2, kp: b, name: "Helper B" },
  ];

  try {
    if (circle.status === "Forming") {
      for (const h of helpers) {
        if (!circle.members[h.seat].joined) {
          await act("join", circle.id, h.kp);
          return { did: `${h.name} joined`, more: true };
        }
      }
      return { did: null, more: false };
    }

    if (circle.status !== "Active") return { did: null, more: false };

    for (const h of helpers) {
      const m = circle.members[h.seat];
      const skipsNow = skip && h.seat === SKIPPER && circle.round === SKIP_ROUND;
      if (!m.paidThisRound && !skipsNow) {
        await act("contribute", circle.id, h.kp);
        return { did: `${h.name} paid`, more: true };
      }
    }

    // Helpers pay a round out only once the visitor has paid their share, so a
    // visitor who stepped away is never paid out from under. They can still
    // press "Pay out this round" themselves at any time.
    if (circle.members[0].paidThisRound && readyToPayOut(circle, Math.floor(Date.now() / 1000))) {
      await act("settle", circle.id, keys.organizer);
      return { did: "Round paid out", more: true };
    }
    // Nothing due in the circle: a good moment to keep the helpers funded.
    if (await topUpHelpers(config.try.helperMinKusd)) return { did: "Helpers topped up", more: false };
    return { did: null, more: false };
  } catch (e) {
    // Someone else got there first (the visitor paid out, another tab ticked),
    // or clocks differ by a second: nothing to do this time.
    if (e instanceof ActionError) return { did: null, more: false };
    throw e;
  }
}

/** Helpers leave a try circle the visitor never joined, taking their deposits back. */
export async function abandon(keys: TryKeys, circle: CircleView): Promise<void> {
  const [a, b] = keys.helpers;
  for (const [seat, kp] of [[1, a], [2, b]] as const) {
    if (circle.members[seat].joined) {
      try {
        await act("leave", circle.id, kp);
      } catch {
        /* already left, or the circle started meanwhile */
      }
    }
  }
}
