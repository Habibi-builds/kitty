/**
 * End-to-end test of "Try a 3-minute circle" on Stellar testnet, through the
 * real routes on http://localhost:3000 (dev server must be running).
 *
 * The visitor is a Stellar CLI identity standing in for a browser wallet: it
 * gets test money, asks /api/try for a circle, joins and pays its own share
 * each round. Everything else (helpers joining, helpers paying, paying out)
 * comes from /api/try/[id]/tick, as the circle page would call it.
 *
 * Usage (from web/):  npx tsx scripts/e2e-try.ts <identity> <skip|noskip>
 */
import { execFileSync } from "node:child_process";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "../lib/config";
import { runCircleAction } from "../lib/actions";
import { getTestMoney } from "../lib/test-money";
import { readAccount } from "../lib/account";
import { readCircle } from "../lib/kitty-read";
import { formatKusd } from "../lib/format";
import { nameOf } from "../lib/try";

const STELLAR = process.env.STELLAR_BIN ?? "C:/Program Files (x86)/Stellar CLI/stellar.exe";
const BASE = "http://localhost:3000";
const [identity, mode] = process.argv.slice(2);
if (!identity || !["skip", "noskip"].includes(mode)) throw new Error("usage: tsx scripts/e2e-try.ts <identity> <skip|noskip>");
const skip = mode === "skip";

const secret = execFileSync(STELLAR, ["keys", "secret", identity], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const kp = Keypair.fromSecret(secret);
const address = kp.publicKey();
const sign = async (x: string) => {
  const tx = TransactionBuilder.fromXDR(x, config.networkPassphrase);
  tx.sign(kp);
  return tx.toXDR();
};

const tag = `[${mode}]`;
const log = (...a: unknown[]) => console.log(tag, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok: boolean, label: string, detail = "") => {
  if (!ok) failures++;
  log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
};

async function post(path: string, body: object) {
  const res = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function main() {
  // Test money, as a brand-new browser wallet would get it.
  const acct = await readAccount(address);
  if (!acct.exists || acct.kusd === null || acct.kusd < BigInt(200e7)) {
    await getTestMoney({ address, account: acct, sign, onStep: () => {}, faucetUrl: `${BASE}/api/faucet` });
  }
  const start = (await readAccount(address)).kusd ?? BigInt(0);
  log("visitor KUSD at start:", formatKusd(start));

  // Bad input is refused.
  check((await post("/api/try", { address: "GABC", skip })).status === 400, "invalid address refused");
  check((await post("/api/try", { address, skip: "yes" })).status === 400, "missing choice refused");

  // Create.
  const t0 = Date.now();
  const created = await post("/api/try", { address, skip });
  check(created.status === 200, "circle created", `${JSON.stringify(created.body)} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const id = Number(created.body.id);
  const token = String(created.body.token);

  // A second one for the same wallet is refused and points back to the first.
  const again = await post("/api/try", { address, skip });
  check(again.status === 429 && again.body.id === id, "second circle refused", String(again.body.error));

  // In the no-skip run, round-3 ticks send a forged "skip" token: Helper A must still pay.
  const forged = "1." + token.slice(2).replace(/.$/, (ch) => (ch === "A" ? "B" : "A"));

  // Helpers join.
  for (let i = 0; i < 6; i++) {
    const t = await post(`/api/try/${id}/tick`, { token });
    log("tick:", t.body.did ?? "nothing", t.status !== 200 ? t.body : "");
    if (!t.body.more) break;
  }
  let c = await readCircle(id);
  check(c.members[1].joined && c.members[2].joined && !c.members[0].joined, "helpers joined, visitor not yet");
  check(nameOf(c, 1) === "Helper A" && nameOf(c, 2) === "Helper B", "helper names", `${nameOf(c, 1)}, ${nameOf(c, 2)}`);

  // The visitor joins with their own key (their wallet), which starts the circle.
  await runCircleAction({ action: "join", circleId: id, address, sign });
  c = await readCircle(id);
  check(c.status === "Active", "visitor joined, circle started");

  // Rounds: the visitor pays its share; ticks do the rest.
  const deadline = Date.now() + 9 * 60_000;
  let lastRound = -1;
  while (Date.now() < deadline) {
    c = await readCircle(id);
    if (c.status !== "Active") break;
    if (c.round !== lastRound) {
      log(`round ${c.round + 1}: ${nameOf(c, c.round)}'s turn`);
      lastRound = c.round;
    }
    if (!c.members[0].paidThisRound) {
      await runCircleAction({ action: "contribute", circleId: id, address, sign });
      log("  visitor paid");
      continue;
    }
    const t = await post(`/api/try/${id}/tick`, { token: !skip && c.round === 2 ? forged : token });
    if (t.body.did) log("  tick:", t.body.did);
    if (!t.body.more) await sleep(4000);
  }

  c = await readCircle(id);
  const end = (await readAccount(address)).kusd ?? BigInt(0);
  check(c.status === "Completed", "circle completed", c.status);
  log("final:");
  for (const m of c.members) {
    log(`  ${nameOf(c, m.turn).padEnd(9)} put in ${formatKusd(m.totalPaidIn).padStart(9)}  got back ${formatKusd(m.totalReceived).padStart(12)}  missed ${m.missedCount}`);
  }
  if (skip) {
    check(c.members[1].missedCount === 1, "Helper A skipped round 3");
    check(c.members[2].missedCount === 0, "Helper B never missed");
  } else {
    check(c.members.every((m) => m.missedCount === 0), "nobody missed, forged skip token ignored");
  }
  log("visitor KUSD change:", formatKusd(end - start, { signed: true }));
  log(failures ? `${failures} check(s) failed` : "all checks passed");
  process.exitCode = failures ? 1 : 0;
}

void main();
