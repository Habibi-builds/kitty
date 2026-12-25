/**
 * End-to-end test of "Start your own circle" with member names, on Stellar
 * testnet. Three CLI identities: the first is the organizer and turn 1.
 *
 *   create <base>                   Create a 3-member circle the way /new does:
 *                                   save a names draft, sign create_circle,
 *                                   confirm the names. Forged and repeated
 *                                   confirms must be refused. The circle page
 *                                   must show "Aisha", "Chidi", "Member 3".
 *
 *   bot <base> <id> <chat id>       The test chat follows the circle; all three
 *                                   join and pay round 1; the bot (pg_cron on
 *                                   <base>) pays it out. The bot's payout message
 *                                   must name "Aisha" (checked against the
 *                                   bot's sent-message record).
 *
 * The bot step runs against production after deploying, because the
 * production cron shares the database with local runs.
 *
 * Secrets are read from .env.local and the Stellar CLI into this process
 * only, never printed.
 *
 * Usage (from web/):
 *   npx tsx scripts/e2e-new.ts create http://localhost:3000
 *   npx tsx scripts/e2e-new.ts bot https://kitty-nine-amber.vercel.app <id> <chat id>
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const STELLAR = process.env.STELLAR_BIN ?? "C:/Program Files (x86)/Stellar CLI/stellar.exe";
const IDENTITIES = ["kitty-t1", "kitty-t2", "kitty-t3"];
const NAMES = ["Aisha", "Chidi", null];
const CONTRIBUTION = BigInt(10) * BigInt(10_000_000); // 10 KUSD
const FEES = [200, 100, 0]; // Gentle, 3 members

const [phase, BASE, idArg, chatId] = process.argv.slice(2);
if (!["create", "bot"].includes(phase) || !/^https?:\/\//.test(BASE ?? "")) {
  throw new Error("usage: tsx scripts/e2e-new.ts create <base> | bot <base> <id> <chat id>");
}

const log = (...a: unknown[]) => console.log(`[new ${phase}]`, ...a);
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
  const res = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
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

  const people = IDENTITIES.map((name) => {
    const secret = execFileSync(STELLAR, ["keys", "secret", name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const kp = Keypair.fromSecret(secret);
    const sign = async (x: string) => {
      const tx = TransactionBuilder.fromXDR(x, config.networkPassphrase);
      tx.sign(kp);
      return tx.toXDR();
    };
    return { name, address: kp.publicKey(), sign };
  });
  const members = people.map((p) => p.address);
  const organizer = people[0];

  if (phase === "create") {
    const { createCircle } = await import("../lib/create");

    // Drafts that must be refused.
    check((await post("/api/names/draft", { organizer: organizer.address, members, names: [null, null, null] })).status === 400, "a draft with no names is refused");
    check((await post("/api/names/draft", { organizer: organizer.address, members, names: ["Aisha", "www.x", null] })).status === 400, "a link as a name is refused");
    check((await post("/api/names/draft", { organizer: organizer.address, members, names: ["Aisha", "aisha", null] })).status === 400, "duplicate names are refused");

    // An earlier attempt that was abandoned (cancelled in the wallet), plus a
    // stranger's draft for the same members that tries to remove it with a guessed code.
    const abandoned = await post("/api/names/draft", { organizer: organizer.address, members, names: ["Old", null, null] });
    check(abandoned.status === 200, "an abandoned first attempt saved a draft");
    const guess = await post("/api/names/draft", { organizer: organizer.address, members, names: [null, "X", null], replaces: randomBytes(24).toString("base64url") });
    const strangerCode = String(guess.body.code);

    // 1. The retry replaces the abandoned draft (the page sends its code).
    const draft = await post("/api/names/draft", { organizer: organizer.address, members, names: NAMES, replaces: String(abandoned.body.code) });
    check(draft.status === 200 && typeof draft.body.code === "string", "names draft saved", draft.status === 200 ? "" : JSON.stringify(draft.body));
    const code = String(draft.body.code);

    // The stranger's draft still exists (a guessed code removes nothing): it
    // would make the names ambiguous. Here the test removes it with its code.
    const drafts = await sb<unknown[]>(`member_name_drafts?select=id&organizer=eq.${organizer.address}&used=is.false&created_at=gt.${encodeURIComponent(new Date(Date.now() - 60_000).toISOString())}`);
    check(drafts.length === 2, "the abandoned draft was replaced; the stranger's guess removed nothing", `${drafts.length} drafts`);
    await post("/api/names/draft", { organizer: organizer.address, members, names: [null, null, "Tmp"], replaces: strangerCode }).then(async (r) => {
      // ...and this temporary one replaces it in turn, then is replaced by nothing: remove it the same way.
      await post("/api/names/draft", { organizer: organizer.address, members: [members[0], members[1]], names: ["A", null], replaces: String(r.body.code) });
    });

    // 2. The organizer signs create_circle (demo rounds: 2 minutes, 1 minute late window).
    const { hash, circleId } = await createCircle(
      { organizer: organizer.address, members, contribution: CONTRIBUTION, roundSecs: 120, graceSecs: 60, feesBps: FEES },
      organizer.sign,
    );
    log(`created circle ${circleId}`);

    // 3. Forged confirms first.
    const forgedCode = randomBytes(24).toString("base64url");
    const r1 = await post("/api/names/confirm", { circleId, txHash: hash, code: forgedCode });
    check(r1.status === 400, "a made-up code is refused", String(r1.body.error));
    const r2 = await post("/api/names/confirm", { circleId: circleId - 1, txHash: hash, code });
    check(r2.status === 400, "the right code for another circle is refused", String(r2.body.error));
    const r3 = await post("/api/names/confirm", { circleId, txHash: randomBytes(32).toString("hex"), code });
    check(r3.status === 400, "an unknown transaction is refused", String(r3.body.error));

    // The real confirm, then a second one.
    const ok = await post("/api/names/confirm", { circleId, txHash: hash, code });
    check(ok.status === 200, "names confirmed", ok.status === 200 ? "" : JSON.stringify(ok.body));
    const again = await post("/api/names/confirm", { circleId, txHash: hash, code });
    check(again.status === 400, "a second confirm is refused", String(again.body.error));

    const saved = await sb<{ address: string; name: string }[]>(`member_names?select=address,name&circle_id=eq.${circleId}`);
    check(saved.length === 2 && saved.some((s) => s.address === members[0] && s.name === "Aisha") && saved.some((s) => s.address === members[1] && s.name === "Chidi"), "exactly the two names are stored", JSON.stringify(saved.map((s) => s.name)));

    // The page shows them.
    const html = await (await fetch(`${BASE}/circle/${circleId}`)).text();
    check(html.includes("Aisha") && html.includes("Chidi") && html.includes("Member 3"), "the circle page shows Aisha, Chidi and Member 3");
    const api = ((await (await fetch(`${BASE}/api/circle/${circleId}`)).json()) as { circle?: { names?: unknown } }).circle ?? {};
    check(JSON.stringify(api.names) === JSON.stringify(["Aisha", "Chidi", null]), "the circle data carries the names", JSON.stringify(api.names));

    log(`circle id: ${circleId}`);
  } else {
    const id = Number(idArg);
    if (!Number.isInteger(id) || !/^-?\d+$/.test(chatId ?? "")) throw new Error("bot needs <id> <chat id>");
    const { runCircleAction } = await import("../lib/actions");
    const { getTestMoney } = await import("../lib/test-money");
    const { readAccount } = await import("../lib/account");
    const { readCircle } = await import("../lib/kitty-read");
    const { payoutMessage } = await import("../lib/bot/words");
    const { hashOf } = await import("../lib/bot/engine");
    const { payouts } = await import("../lib/new-circle");

    // The test chat follows the circle, through the webhook, as Telegram would deliver /link.
    const linkUpdate = {
      update_id: Date.now(),
      message: { message_id: 1, from: { id: 1, is_bot: false }, chat: { id: Number(chatId), type: "group" }, text: `/link ${id}` },
    };
    const hooked = await post("/api/telegram", linkUpdate, { "x-telegram-bot-api-secret-token": process.env.TELEGRAM_WEBHOOK_SECRET ?? "" });
    check(hooked.status === 200, "/link accepted");
    await sleep(2_000);
    check((await sb<unknown[]>(`bot_follows?select=circle_id&chat_id=eq.${chatId}&circle_id=eq.${id}`)).length === 1, "the test chat follows the circle");

    // Everyone gets test money, joins, and pays round 1.
    for (const p of people) {
      const acct = await readAccount(p.address);
      if (!acct.exists || acct.kusd === null || acct.kusd < BigInt(30) * BigInt(10_000_000)) {
        await getTestMoney({ address: p.address, account: acct, sign: p.sign, onStep: () => {}, faucetUrl: `${BASE}/api/faucet` });
        log(`${p.name} got test money`);
      }
    }
    for (const p of people) {
      await runCircleAction({ action: "join", circleId: id, address: p.address, sign: p.sign });
      log(`${p.name} joined`);
    }
    for (const p of people) {
      await runCircleAction({ action: "contribute", circleId: id, address: p.address, sign: p.sign });
      log(`${p.name} paid round 1`);
    }

    // The production bot pays out round 1 after the round ends (2 minutes) and the late window (1 minute).
    const started = Date.now();
    let c = await readCircle(id);
    while (c.round === 0 && Date.now() - started < 6 * 60_000) {
      await sleep(10_000);
      c = await readCircle(id);
    }
    check(c.round >= 1, "the bot paid out round 1", `round now ${c.round + 1}`);

    // Its payout message names Aisha.
    let rec: { text_hash: string; state: string }[] = [];
    for (let i = 0; i < 12 && !rec.length; i++) {
      rec = await sb(`bot_messages?select=text_hash,state&chat_id=eq.${chatId}&key=eq.payout:${id}:0`);
      if (!rec.length) await sleep(5_000);
    }
    const amount = payouts(CONTRIBUTION, FEES)[0].gets;
    const named = { ...c, names: ["Aisha", "Chidi", null] };
    const expected = hashOf(payoutMessage(named, 0, amount));
    const unnamed = hashOf(payoutMessage({ ...c, names: undefined }, 0, amount));
    log("expected:", payoutMessage(named, 0, amount).text);
    check(rec[0]?.state === "sent", "payout message sent to the test chat");
    check(rec[0]?.text_hash === expected, "the payout message says Aisha", rec[0]?.text_hash === unnamed ? "it said Member 1" : "");

    const html = await (await fetch(`${BASE}/circle/${id}`)).text();
    check(html.includes("Aisha") && html.includes("Member 3"), "the live circle page shows the names");
  }

  log(failures ? `${failures} check(s) FAILED` : "all checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(`[new ${phase}] error:`, e instanceof Error ? e.message : e);
  process.exit(1);
});
