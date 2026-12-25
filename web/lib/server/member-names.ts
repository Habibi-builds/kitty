/**
 * Member names, server side: attaching them to circles, and letting a
 * circle's organizer set them once, right after creating it.
 *
 * How the organizer proves it's them, without signing anything extra (see
 * also supabase/migrations/20261224150000_member_names.sql):
 * 1. draft:   before the wallet opens, the page sends organizer, members and
 *             names. We save them with the fingerprint of a one-time code and
 *             return the code (only that browser has it).
 * 2. confirm: after the circle is created, the page sends the circle id, the
 *             transaction hash and the code. We check on the chain that this
 *             transaction created this circle, recently, for this organizer and
 *             these members; the database then checks the draft predates it.
 *
 * Server only.
 */
import { createHash, randomBytes } from "node:crypto";
import { StrKey, rpc } from "@stellar/stellar-sdk";
import type { CircleView } from "@/lib/kitty";
import { circleCreatedInMeta, readCircle, readCircles, rpcServer } from "@/lib/kitty-read";
import { cleanNames } from "@/lib/names";
import { eq, inList, rest } from "./supabase";

/** Names can be set at most this long after the circle was created. */
/** A one-time code: 24 random bytes, base64url. */
const CODE = /^[A-Za-z0-9_-]{32}$/;

export const CONFIRM_WITHIN_SECS = 10 * 60;
/** At most this many drafts per organizer in 10 minutes. */
const DRAFTS_PER_10_MIN = 5;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const membersHash = (members: string[]) => sha(`kitty-members-v1:${members.join(",")}`);

/* ---------- reading names, with a cache ---------- */

/**
 * Names never change once saved, so a circle that has them is remembered for
 * as long as this server runs. "No names" is remembered only briefly, since a
 * brand-new circle's names arrive a few seconds after it's created.
 */
const cache = new Map<number, { byAddress: Map<string, string> | null; at: number }>();
const NO_NAMES_FOR_MS = 20_000;

async function namesByCircle(ids: number[], timeoutMs: number): Promise<Map<number, Map<string, string>>> {
  const out = new Map<number, Map<string, string>>();
  const now = Date.now();
  const missing: number[] = [];
  for (const id of new Set(ids)) {
    const hit = cache.get(id);
    if (hit && (hit.byAddress || now - hit.at < NO_NAMES_FOR_MS)) {
      if (hit.byAddress) out.set(id, hit.byAddress);
    } else missing.push(id);
  }
  if (!missing.length) return out;
  const rows = await rest<{ circle_id: number; address: string; name: string }[]>(
    `member_names?select=circle_id,address,name&circle_id=${inList(missing)}`,
    { signal: AbortSignal.timeout(timeoutMs) },
  );
  for (const id of missing) {
    const mine = rows.filter((r) => r.circle_id === id);
    const byAddress = mine.length ? new Map(mine.map((r) => [r.address, r.name])) : null;
    cache.set(id, { byAddress, at: now });
    if (byAddress) out.set(id, byAddress);
  }
  return out;
}

function withNames(c: CircleView, byAddress: Map<string, string> | undefined): CircleView {
  if (!byAddress) return c;
  return { ...c, names: c.members.map((m) => byAddress.get(m.address) ?? null) };
}

/**
 * Attach names to circles. Never fails: if the database is slow or down,
 * circles simply show "Member N" (names are a nicety, the circle is the truth).
 */
export async function attachNames<T extends CircleView | Map<number, CircleView>>(target: T, timeoutMs = 1500): Promise<T> {
  const list = target instanceof Map ? [...target.values()] : [target as CircleView];
  try {
    const names = await namesByCircle(
      list.map((c) => c.id),
      timeoutMs,
    );
    if (target instanceof Map) {
      const out = new Map<number, CircleView>();
      for (const [id, c] of target) out.set(id, withNames(c, names.get(id)));
      return out as T;
    }
    const c = target as CircleView;
    return withNames(c, names.get(c.id)) as T;
  } catch {
    return target;
  }
}

/** Read a circle and its names at the same time (names never slow it down by more than `timeoutMs`). */
export async function readNamedCircle(id: number, timeoutMs = 1500): Promise<CircleView> {
  const [circle, names] = await Promise.all([
    readCircle(id),
    namesByCircle([id], timeoutMs).catch(() => new Map<number, Map<string, string>>()),
  ]);
  return withNames(circle, names.get(id));
}

/** Read many circles and their names at the same time (the bot's tick). */
export async function readNamedCircles(ids: number[], timeoutMs = 1500): Promise<Map<number, CircleView>> {
  const [circles, names] = await Promise.all([
    readCircles(ids),
    namesByCircle(ids, timeoutMs).catch(() => new Map<number, Map<string, string>>()),
  ]);
  const out = new Map<number, CircleView>();
  for (const [id, c] of circles) out.set(id, withNames(c, names.get(id)));
  return out;
}

/* ---------- setting names: draft, then confirm ---------- */

export class NamesError extends Error {
  /** True when trying again soon may work (network, not yet confirmed). */
  constructor(
    message: string,
    readonly retry = false,
  ) {
    super(message);
  }
}

export interface DraftInput {
  organizer: unknown;
  members: unknown;
  names: unknown;
  /** The code of this browser's earlier, unused draft, which this one replaces. */
  replaces?: unknown;
}

/** Validate and save a draft. Returns the one-time code. Throws NamesError (phrased for people). */
export async function createDraft(input: DraftInput): Promise<string> {
  const { organizer, members, names, replaces } = input;
  if (typeof organizer !== "string" || !StrKey.isValidEd25519PublicKey(organizer)) throw new NamesError("That organizer address isn't valid.");
  if (!Array.isArray(members) || members.length < 2 || members.length > 20) throw new NamesError("A circle has 2 to 20 members.");
  if (!members.every((m) => typeof m === "string" && StrKey.isValidEd25519PublicKey(m))) throw new NamesError("A member address isn't valid.");
  if (new Set(members).size !== members.length) throw new NamesError("A member appears twice.");
  if (!Array.isArray(names) || names.length !== members.length || !names.every((n) => n === null || typeof n === "string")) {
    throw new NamesError("Send one name (or none) per member.");
  }
  let clean: (string | null)[];
  try {
    clean = cleanNames(names as (string | null)[]);
  } catch (e) {
    throw new NamesError(e instanceof Error ? e.message : "A name isn't allowed.");
  }
  if (clean.every((n) => n === null)) throw new NamesError("There are no names to save.");

  // A retry from the same browser (say, after cancelling in the wallet)
  // replaces its earlier draft, so the two don't count as an ambiguous pair.
  // Only whoever holds that draft's code can remove it.
  if (typeof replaces === "string" && CODE.test(replaces)) {
    await rest(`member_name_drafts?code_hash=${eq(sha(replaces))}&organizer=${eq(organizer)}&used=is.false`, { method: "DELETE" });
  }

  // A little rate limit: drafts per organizer.
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  const recent = await rest<unknown[]>(
    `member_name_drafts?select=id&organizer=${eq(organizer)}&created_at=gt.${encodeURIComponent(since)}`,
  );
  if (recent.length >= DRAFTS_PER_10_MIN) throw new NamesError("Too many tries just now. Please wait a few minutes.");

  const code = randomBytes(24).toString("base64url");
  await rest("member_name_drafts", {
    method: "POST",
    body: { code_hash: sha(code), organizer, members_hash: membersHash(members as string[]), names: clean },
  });
  return code;
}

export interface ConfirmInput {
  circleId: unknown;
  txHash: unknown;
  code: unknown;
}

/**
 * Check on the chain that `txHash` created circle `circleId` within the last
 * 10 minutes, then save the draft's names. Throws NamesError.
 */
export async function confirmNames(input: ConfirmInput, now = Date.now()): Promise<void> {
  const { circleId, txHash, code } = input;
  if (typeof circleId !== "number" || !Number.isInteger(circleId) || circleId < 0) throw new NamesError("Unknown circle.");
  if (typeof txHash !== "string" || !/^[0-9a-f]{64}$/i.test(txHash)) throw new NamesError("That transaction isn't valid.");
  if (typeof code !== "string" || !CODE.test(code)) throw new NamesError("That code isn't valid.");

  let tx: rpc.Api.GetTransactionResponse;
  try {
    tx = await rpcServer().getTransaction(txHash);
  } catch {
    throw new NamesError("Couldn't reach Stellar just now. Please try again.", true);
  }
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new NamesError("That transaction isn't confirmed yet.", true);
  const created = circleCreatedInMeta(tx.resultMetaXdr, circleId, tx.ledger);
  if (!created) throw new NamesError("That transaction didn't create this circle.");
  const txTime = Number(tx.createdAt) * 1000;
  if (!Number.isFinite(txTime) || now - txTime > CONFIRM_WITHIN_SECS * 1000) {
    throw new NamesError("Names can only be set in the first 10 minutes after creating a circle.");
  }

  const members = created.members.map((m) => m.address);
  const outcome = await rest<string>("rpc/save_member_names", {
    method: "POST",
    body: {
      p_code_hash: sha(code),
      p_circle_id: circleId,
      p_organizer: created.organizer,
      p_members_hash: membersHash(members),
      p_members: members,
      p_tx_time: new Date(txTime).toISOString(),
    },
  });
  if (outcome === "saved") {
    cache.delete(circleId);
    return;
  }
  throw new NamesError(
    outcome === "already"
      ? "This circle's names were already set."
      : outcome === "ambiguous"
        ? "Names couldn't be saved safely for this circle, because another set of names was sent for the same members."
        : "These names don't match this circle, or they were sent too late.",
  );
}
