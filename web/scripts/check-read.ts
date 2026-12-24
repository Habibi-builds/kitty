/**
 * Checks the one-call circle read (storage entry + local coverage) against the
 * contract's own get_circle and coverage_bps, for every circle on testnet.
 * Usage (from web/): npx tsx scripts/check-read.ts
 */
import { Client } from "@kitty/client";
import { config } from "../lib/config";
import { toView } from "../lib/kitty";
import { readCircle } from "../lib/kitty-read";

const client = new Client({ contractId: config.kittyContractId, networkPassphrase: config.networkPassphrase, rpcUrl: config.rpcUrl });
const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
async function main() {
let bad = 0;
for (let id = 1; ; id++) {
  const [c, cov] = await Promise.all([client.get_circle({ circle_id: id }), client.coverage_bps({ circle_id: id })]);
  if (c.result.isErr()) {
    console.log(`circle ${id}: not found (end)`);
    try {
      await readCircle(id);
      console.log("  FAIL: new read found it");
      bad++;
    } catch (e) {
      console.log(`  new read says: ${(e as { kind?: string }).kind}`);
      if ((e as { kind?: string }).kind !== "not-found") bad++;
    }
    break;
  }
  const want = { ...toView(id, c.result.unwrap(), 0), coverageBps: Number(cov.result.unwrap()) };
  const got = await readCircle(id);
  const same = json({ ...got, ledger: 0 }) === json(want);
  if (!same) bad++;
  console.log(`circle ${id}: ${same ? "same" : "DIFFERENT"}  status=${got.status} coverage=${got.coverageBps} (contract ${want.coverageBps}) ledger=${got.ledger}`);
}
console.log(bad ? `${bad} mismatch(es)` : "all match");
process.exitCode = bad ? 1 : 0;
}
void main();
