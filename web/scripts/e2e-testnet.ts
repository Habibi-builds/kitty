/**
 * End-to-end test of the circle page's write path on Stellar testnet.
 *
 * Runs the exact code the page uses (lib/actions.ts and lib/test-money.ts),
 * but signs with Stellar CLI identities instead of a browser wallet.
 * Secret keys are read from the CLI into memory only; nothing is printed.
 *
 * Needs: the dev server on http://localhost:3000 (for /api/faucet) and a
 * fresh 3-member circle whose members are kitty-t1, kitty-t2, kitty-t3:
 *   kitty-t1  has KUSD already
 *   kitty-t2  brand new: this script creates it, adds KUSD and funds it
 *   kitty-t3  exists and trusts KUSD but holds none
 *
 * Usage (from web/):
 *   npx tsx scripts/e2e-testnet.ts <circleId> [funded] [fresh] [empty]
 * The three identity names default to kitty-t1, kitty-t2, kitty-t3.
 */
import { execFileSync } from "node:child_process";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "../lib/config";
import { runCircleAction, type CircleAction } from "../lib/actions";
import { getTestMoney } from "../lib/test-money";
import { readAccount } from "../lib/account";
import { readCircle } from "../lib/kitty-read";
import { explainError } from "../lib/errors";
import { formatKusd } from "../lib/format";

const STELLAR = process.env.STELLAR_BIN ?? "C:/Program Files (x86)/Stellar CLI/stellar.exe";
const circleId = Number(process.argv[2]);
if (!Number.isInteger(circleId)) throw new Error("usage: tsx scripts/e2e-testnet.ts <circleId> [funded] [fresh] [empty]");
const [funded = "kitty-t1", fresh = "kitty-t2", empty = "kitty-t3"] = process.argv.slice(3);

/** A signer for a CLI identity. The secret never leaves this process. */
function cliSigner(identity: string) {
  const secret = execFileSync(STELLAR, ["keys", "secret", identity], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const kp = Keypair.fromSecret(secret);
  return {
    address: kp.publicKey(),
    sign: async (xdr: string) => {
      const tx = TransactionBuilder.fromXDR(xdr, config.networkPassphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

let failures = 0;
const log = (ok: boolean, label: string, detail: string) => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}\n      ${detail}`);
};

async function expectOk(who: ReturnType<typeof cliSigner>, name: string, action: CircleAction) {
  const phases: string[] = [];
  try {
    const { hash, circle } = await runCircleAction({ action, circleId, address: who.address, sign: who.sign, onPhase: (p) => phases.push(p) });
    log(true, `${name}: ${action}`, `phases ${phases.join(" > ")}  ${config.explorerUrl}/tx/${hash}`);
    // The page shows the circle straight from the confirmed transaction: it
    // must be exactly what a fresh read of the chain returns.
    const fresh = await readCircle(circleId);
    const same = !!circle && json(circle) === json(fresh);
    log(same, `${name}: ${action}: state from the transaction matches a fresh read`, circle ? `ledger ${circle.ledger}` : "no state in the result");
  } catch (e) {
    log(false, `${name}: ${action}`, (e as Error).message);
  }
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

async function expectRefused(who: ReturnType<typeof cliSigner>, name: string, action: CircleAction, expected: RegExp) {
  let signed = false;
  try {
    await runCircleAction({
      action,
      circleId,
      address: who.address,
      sign: async (x) => {
        signed = true;
        return who.sign(x);
      },
    });
    log(false, `${name}: ${action} should be refused`, "it went through");
  } catch (e) {
    const msg = (e as Error).message;
    log(expected.test(msg) && !signed, `${name}: ${action} refused before signing`, `"${msg}"`);
  }
}

async function main() {
  const t1 = cliSigner(funded);
  const t2 = cliSigner(fresh);
  const t3 = cliSigner(empty);
  const outsider = cliSigner("kitty-m1");

  console.log(`Circle ${circleId} on ${config.network}\n`);

  // Get test money for a brand-new wallet: friendbot, trustline (signed), faucet.
  const steps: string[] = [];
  try {
    const { hash } = await getTestMoney({
      address: t2.address,
      account: await readAccount(t2.address),
      sign: t2.sign,
      onStep: (s) => steps.push(s),
      faucetUrl: "http://localhost:3000/api/faucet",
    });
    const acct = await readAccount(t2.address);
    log(acct.kusd === BigInt(1000e7), "t2: get test money (new account)", `steps ${steps.join(" > ")}; balance ${formatKusd(acct.kusd ?? BigInt(0))}; tx ${hash}`);
  } catch (e) {
    log(false, "t2: get test money", (e as Error).message);
  }

  // Wallet cancel and not-a-member, all explained in plain English.
  log(
    /cancelled in your wallet/.test(explainError({ code: -4, message: "User declined access" })),
    "wallet cancel is explained",
    explainError({ code: -4, message: "User declined access" }),
  );
  await expectRefused(outsider, "outsider", "join", /isn't one of this circle's members/);
  await expectRefused(t1, "t1", "contribute", /isn't running a round/);
  await expectRefused(t1, "t1", "settle", /isn't running a round/);
  await expectRefused(t1, "t1", "leave", /haven't joined/);

  // Join, double join, leave, join again.
  await expectOk(t1, "t1", "join");
  await expectRefused(t1, "t1", "join", /already joined/);
  await expectOk(t1, "t1", "leave");
  await expectOk(t1, "t1", "join");

  // A member with a KUSD trustline but no KUSD: the token's own error must not
  // be mistaken for a Kitty error with the same number.
  await expectRefused(t3, "t3 (0 KUSD)", "join", /don't have enough KUSD/);
  const res = await fetch("http://localhost:3000/api/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: t3.address }),
  });
  log(res.ok, "t3: faucet", JSON.stringify(await res.json()));
  await expectOk(t3, "t3", "join");

  // The last join starts the circle.
  await expectOk(t2, "t2", "join");
  let c = await readCircle(circleId);
  log(c.status === "Active", "circle started", `status ${c.status}, round ${c.round + 1}`);
  await expectRefused(t2, "t2", "leave", /already started/);

  // Round 1: pay, double pay, too-early payout, everyone pays, anyone pays out.
  await expectOk(t1, "t1", "contribute");
  await expectRefused(t1, "t1", "contribute", /already paid this round/);
  await expectRefused(outsider, "outsider", "settle", /too early to pay out/);
  await expectOk(t2, "t2", "contribute");
  await expectOk(t3, "t3", "contribute");
  const before = await readAccount(t1.address);
  await expectOk(outsider, "outsider (anyone)", "settle");
  const after = await readAccount(t1.address);
  c = await readCircle(circleId);
  log(
    c.round === 1 && c.members[0].received,
    "round 1 paid out to t1",
    `t1 got ${formatKusd((after.kusd ?? BigInt(0)) - (before.kusd ?? BigInt(0)))}; now round ${c.round + 1} of 3`,
  );

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  process.exitCode = failures ? 1 : 0;
}

void main();
