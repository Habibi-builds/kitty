/**
 * End-to-end test of the Kitty bot on Stellar testnet, through the real
 * routes on http://localhost:3000 (dev server must be running) and a real
 * Telegram chat.
 *
 * 1. A try circle is created for a CLI identity (the visitor), as /try does.
 * 2. The test chat follows it: a /link update is posted to /api/telegram with
 *    the webhook secret, exactly as Telegram would.
 * 3. The visitor joins and pays; the helpers act through /api/try/[id]/tick;
 *    /api/bot/tick runs after every step, as pg_cron would.
 * 4. When the circle is complete, the bot's sent-message records in Supabase
 *    are checked: one status message per round, every payout once, the
 *    covered message in skip mode, one summary. Then 5 more ticks must send
 *    nothing new, and a repeated pay-out must be refused safely.
 *
 * Secrets are read from .env.local into this process only, never printed.
 *
 * Usage (from web/):  npx tsx scripts/e2e-bot.ts <identity> <skip|noskip> <chat id>
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

// Load .env.local before importing anything that reads it.
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const STELLAR = process.env.STELLAR_BIN ?? "C:/Program Files (x86)/Stellar CLI/stellar.exe";
const BASE = "http://localhost:3000";
const [identity, mode, chatId] = process.argv.slice(2);
if (!identity || !["skip", "noskip"].includes(mode) || !/^-?\d+$/.test(chatId ?? "")) {
  throw new Error("usage: tsx scripts/e2e-bot.ts <identity> <skip|noskip> <chat id>");
}
const skip = mode === "skip";

const tag = `[bot ${mode}]`;
const log = (...a: unknown[]) => console.log(tag, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok: boolean, label: string, detail = "") => {
  if (!ok) failures++;
  log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
};

const supabase = (process.env.SUPABASE_URL ?? "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
async function sb<T>(path: string): Promise<T> {
  const res = await fetch(`${supabase}/rest/v1/${path}`, { headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` } });
  if (!res.ok) throw new Error(`supabase ${path.split("?")[0]}: ${res.status}`);
  return (await res.json()) as T;
}

async function post(path: string, body: object, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* plain text */
  }
  return { status: res.status, body: json };
}

async function main() {
  const { config } = await import("../lib/config");
  const { runCircleAction } = await import("../lib/actions");
  const { getTestMoney } = await import("../lib/test-money");
  const { readAccount } = await import("../lib/account");
  const { readCircle } = await import("../lib/kitty-read");
  const { settleAsBot } = await import("../lib/bot/settle");

  const secret = execFileSync(STELLAR, ["keys", "secret", identity], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const kp = Keypair.fromSecret(secret);
  const address = kp.publicKey();
  const sign = async (x: string) => {
    const tx = TransactionBuilder.fromXDR(x, config.networkPassphrase);
    tx.sign(kp);
    return tx.toXDR();
  };

  const tickSecret = (await sb<{ value: string }[]>("bot_settings?select=value&name=eq.tick_secret"))[0]?.value;
  if (!tickSecret) throw new Error("no tick secret: apply the first migration");
  const botTick = () => post("/api/bot/tick", {}, { "x-kitty-tick": tickSecret });
  const hook = (update: object, secretHeader = process.env.TELEGRAM_WEBHOOK_SECRET ?? "") =>
    post("/api/telegram", update, { "x-telegram-bot-api-secret-token": secretHeader });

  // The routes refuse callers without the right secret.
  check((await post("/api/bot/tick", {}, { "x-kitty-tick": "wrong" })).status === 403, "tick without the secret refused");
  check((await hook({ update_id: 1 }, "wrong")).status === 403, "webhook without the secret refused");

  // Test money, then a try circle.
  const acct = await readAccount(address);
  if (!acct.exists || acct.kusd === null || acct.kusd < BigInt(200e7)) {
    await getTestMoney({ address, account: acct, sign, onStep: () => {}, faucetUrl: `${BASE}/api/faucet` });
  }
  const created = await post("/api/try", { address, skip });
  check(created.status === 200, "try circle created", JSON.stringify(created.body));
  const id = Number(created.body.id);
  const token = String(created.body.token);

  // The test chat follows it, through the webhook, as Telegram would deliver /link.
  const linkUpdate = {
    update_id: Date.now(),
    message: { message_id: 1, from: { id: 1, is_bot: false }, chat: { id: Number(chatId), type: "group" }, text: `/link ${id}` },
  };
  check((await hook(linkUpdate)).status === 200, "/link accepted");
  check((await hook(linkUpdate)).status === 200, "the same update again is accepted (and ignored)");
  const follows = await sb<unknown[]>(`bot_follows?select=circle_id&chat_id=eq.${chatId}&circle_id=eq.${id}`);
  check(follows.length === 1, "chat follows the circle");

  // Run the circle: visitor acts, helpers act, the bot ticks after every step.
  const started = Date.now();
  let ticks = 0;
  let settledByBot = 0;
  while (Date.now() - started < 9 * 60_000) {
    const c = await readCircle(id);
    if (c.status === "Completed" || c.status === "WoundDown") break;
    const me = c.members[0];
    try {
      if (c.status === "Forming" && c.members[1].joined && c.members[2].joined && !me.joined) {
        await runCircleAction({ action: "join", circleId: id, address, sign });
        log("visitor joined");
      } else if (c.status === "Active" && !me.paidThisRound) {
        await runCircleAction({ action: "contribute", circleId: id, address, sign });
        log(`visitor paid round ${c.round + 1}`);
      }
    } catch (e) {
      log("visitor action skipped:", e instanceof Error ? e.message : e);
    }
    const t = await post(`/api/try/${id}/tick`, { token });
    if (t.body.did) log("helpers:", t.body.did);
    const b = await botTick();
    ticks++;
    const settled = (b.body.settled as number[] | undefined) ?? [];
    if (settled.includes(id)) {
      settledByBot++;
      log("bot paid out a round");
    }
    if (b.status !== 200) log("bot tick status", b.status, JSON.stringify(b.body));
    await sleep(t.body.more ? 500 : 3_000);
  }
  // A few more ticks so the last changes are announced.
  for (let i = 0; i < 3; i++) await botTick();
  const final = await readCircle(id);
  check(final.status === "Completed", "circle completed", `${final.status} after ${ticks} ticks, ${settledByBot} round(s) paid out by the bot`);

  // What the bot sent to the test chat, from its records.
  type Row = { key: string; state: string; message_id: string | null };
  const rows = await sb<Row[]>(`bot_messages?select=key,state,message_id&chat_id=eq.${chatId}&key=like.*:${id}*`);
  const mine = rows.filter((r) => r.key.split(":")[1] === String(id));
  const has = (k: string) => mine.some((r) => r.key === k && r.state === "sent" && r.message_id);
  check(has(`status:${id}:forming`), "status message while forming");
  for (const r of [0, 1, 2]) {
    check(has(`status:${id}:${r}`), `one status message for round ${r + 1}`);
    check(has(`round:${id}:${r}`), `round ${r + 1} started, announced`);
    check(has(`payout:${id}:${r}`), `round ${r + 1} payout, announced`);
  }
  check(has(`summary:${id}`), "final summary sent");
  const covered = mine.filter((r) => r.key.startsWith(`covered:${id}:`));
  if (skip) check(covered.some((r) => r.key === `covered:${id}:2:1`), "Helper A's missed payment: covered message sent");
  else check(covered.length === 0, "no covered message when everyone paid");
  check(mine.every((r) => r.state === "sent"), "every record is marked sent", `${mine.length} records`);

  // Repeated ticks send nothing new.
  const before = JSON.stringify(mine.map((r) => [r.key, r.message_id]).sort());
  for (let i = 0; i < 5; i++) await botTick();
  const after = (await sb<Row[]>(`bot_messages?select=key,state,message_id&chat_id=eq.${chatId}&key=like.*:${id}*`)).filter(
    (r) => r.key.split(":")[1] === String(id),
  );
  check(JSON.stringify(after.map((r) => [r.key, r.message_id]).sort()) === before, "5 more ticks sent nothing new");

  // Paying out again is refused safely (simulated, nothing sent).
  check((await settleAsBot(final)) === null, "a repeated pay-out is refused without sending anything");

  log(failures ? `${failures} check(s) FAILED` : "all checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(tag, "error:", e instanceof Error ? e.message : e);
  process.exit(1);
});
