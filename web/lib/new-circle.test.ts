/**
 * Unit tests for "Start your own circle": name rules, Fair Turns presets,
 * payouts, member checks, the invite message, and the name-draft checks
 * that run before anything touches the network.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { cleanNames, nameProblem, namesProblems, normalizeName } from "@/lib/names";
import {
  MAX_FEE_BPS,
  ROUNDS,
  addressProblem,
  falling,
  inviteMessage,
  parseKusd,
  parsePercent,
  payouts,
  percentText,
  presetFees,
  type MemberRow,
} from "@/lib/new-circle";
import { isWalletAddress } from "@/lib/address";
import { confirmNames, createDraft, membersHash, NamesError } from "@/lib/server/member-names";
import { nameOf } from "@/lib/try";

const UNIT = BigInt(10_000_000);
const addr = () => Keypair.random().publicKey();

/* ---------- names ---------- */

test("names: plain names in any language are allowed", () => {
  for (const n of ["Aisha", "Chidi O.", "Mary-Jane", "O'Neil", "Zoë", "Ngozi 2", "陈伟", "Олег"]) {
    assert.equal(nameProblem(n), null, n);
  }
});

test("names: spaces are tidied and empty means no name", () => {
  assert.equal(normalizeName("  Aisha   B  "), "Aisha B");
  assert.equal(normalizeName("Aisha\nB\t"), "Aisha B");
  assert.equal(nameProblem("   "), null);
  assert.deepEqual(cleanNames(["  Aisha ", "", null]), ["Aisha", null, null]);
});

test("names: links, markup, handles and long names are refused", () => {
  for (const n of [
    "www.scam",
    "pay.me now",
    "evil.com",
    "a..b",
    "@admin",
    "<b>hi</b>",
    "*bold*",
    "a/b",
    "x".repeat(21),
    "_x_",
    "[link](x)",
  ]) {
    assert.ok(nameProblem(n), `should refuse ${JSON.stringify(n)}`);
  }
  assert.equal(nameProblem("x".repeat(20)), null);
});

test("names: names that would be confused with Kitty's own labels are refused", () => {
  for (const n of ["Member 3", "member3", "Helper A", "helper b", "You", "Organizer", "Kitty"]) {
    assert.ok(nameProblem(n), n);
  }
  assert.equal(nameProblem("Members"), null);
});

test("names: duplicates within a circle are refused (ignoring case and spaces)", () => {
  const problems = namesProblems(["Aisha", "", " aisha ", "Chidi"]);
  assert.equal(problems[0], null);
  assert.equal(problems[1], null);
  assert.ok(problems[2]);
  assert.equal(problems[3], null);
  assert.throws(() => cleanNames(["Aisha", "AISHA"]));
});

test("names: shown names win, then try-circle helpers, then Member N", () => {
  const c = { organizer: addr(), members: [{ address: addr() }, { address: addr() }, { address: addr() }], names: ["Aisha", null, "Chidi"] };
  assert.equal(nameOf(c as never, 0), "Aisha");
  assert.equal(nameOf(c as never, 1), "Member 2");
  assert.equal(nameOf(c as never, 2), "Chidi");
  assert.equal(nameOf({ ...c, names: undefined } as never, 0), "Member 1");
});

/* ---------- amount ---------- */

test("amount: up to 2 decimals, positive, not huge", () => {
  assert.equal(parseKusd("100"), BigInt(100) * UNIT);
  assert.equal(parseKusd("12.5"), BigInt(125) * (UNIT / BigInt(10)));
  assert.equal(parseKusd("0.01"), UNIT / BigInt(100));
  assert.equal(parseKusd("1,000"), BigInt(1000) * UNIT);
  for (const bad of ["", "0", "0.00", "-5", "1.234", "abc", "1e3", "10000000", "1.2.3"]) {
    assert.equal(parseKusd(bad), null, bad);
  }
});

/* ---------- schedule ---------- */

test("schedule: the default late window fits inside the round and is one of its options", () => {
  for (const [k, r] of Object.entries(ROUNDS)) {
    assert.ok(r.grace.includes(r.defaultGrace), k);
    for (const g of r.grace) assert.ok(g >= 0 && g <= r.secs, `${k} ${g}`);
  }
  assert.equal(ROUNDS.weekly.defaultGrace, 86_400);
  assert.equal(ROUNDS.demo.secs, 120);
  assert.equal(ROUNDS.demo.defaultGrace, 60);
  assert.equal(ROUNDS.monthly.secs, 30 * 86_400);
});

/* ---------- Fair Turns ---------- */

test("fees: presets fall evenly from the top rate to 0, never above 20%, for 2 to 20 members", () => {
  for (let n = 2; n <= 20; n++) {
    for (const plan of ["off", "gentle", "standard"] as const) {
      const f = presetFees(plan, n);
      assert.equal(f.length, n);
      assert.equal(f[n - 1], 0, `${plan} ${n}: last turn pays nothing`);
      assert.equal(f[0], plan === "off" ? 0 : plan === "gentle" ? 200 : 400);
      for (let i = 1; i < n; i++) assert.ok(f[i] <= f[i - 1], `${plan} ${n}: falling`);
      assert.ok(f.every((b) => Number.isInteger(b) && b >= 0 && b <= MAX_FEE_BPS));
    }
  }
  assert.deepEqual(falling(400, 5), [400, 300, 200, 100, 0]);
  assert.deepEqual(falling(200, 3), [200, 100, 0]);
});

test("fees: custom percentages are 0 to 20 with at most one decimal", () => {
  assert.equal(parsePercent("2"), 200);
  assert.equal(parsePercent("2.5"), 250);
  assert.equal(parsePercent("2,5"), 250);
  assert.equal(parsePercent("0"), 0);
  assert.equal(parsePercent("20"), 2000);
  for (const bad of ["20.1", "21", "-1", "", "2.55", "abc"]) assert.equal(parsePercent(bad), null, bad);
  assert.equal(percentText(200), "2%");
  assert.equal(percentText(250), "2.5%");
  assert.equal(percentText(133), "1.33%");
});

test("payouts: each turn receives the pot minus its fee, rounded down like Kitty does", () => {
  const p = payouts(BigInt(100) * UNIT, [400, 200, 0]);
  assert.equal(p[0].pot, BigInt(300) * UNIT);
  assert.equal(p[0].fee, BigInt(12) * UNIT);
  assert.equal(p[0].gets, BigInt(288) * UNIT);
  assert.equal(p[1].gets, BigInt(294) * UNIT);
  assert.equal(p[2].gets, BigInt(300) * UNIT);
  // Rounding: 3 × 0.01 KUSD at 1.33% → fee rounds down.
  const tiny = payouts(UNIT / BigInt(100), [133, 0, 0]);
  assert.equal(tiny[0].fee, (BigInt(300_000) * BigInt(133)) / BigInt(10_000));
});

/* ---------- members ---------- */

test("members: bad addresses, secret keys and duplicates are flagged as you type", () => {
  const k = Keypair.random();
  const a = addr();
  const rows: MemberRow[] = [
    { id: "1", address: a, name: "" },
    { id: "2", address: "GABC", name: "" },
    { id: "3", address: k.secret(), name: "" },
    { id: "4", address: ` ${a} `, name: "" },
    { id: "5", address: "", name: "" },
  ];
  assert.equal(addressProblem(rows, 0), null);
  assert.match(addressProblem(rows, 1)!, /isn't a wallet address/);
  assert.match(addressProblem(rows, 2)!, /secret key/);
  assert.match(addressProblem(rows, 3)!, /Turn 1 already/);
  assert.equal(addressProblem(rows, 4), null, "an empty row says nothing while typing");
  assert.ok(addressProblem(rows, 4, true), "but does on Create");
});

test("members: the light address check agrees with the Stellar SDK", () => {
  for (let i = 0; i < 300; i++) {
    const k = Keypair.random();
    assert.ok(isWalletAddress(k.publicKey()));
    assert.ok(!isWalletAddress(k.secret()));
    const p = k.publicKey();
    const typo = p.slice(0, 30) + (p[30] === "Q" ? "R" : "Q") + p.slice(31);
    assert.ok(!isWalletAddress(typo));
  }
});

/* ---------- invite ---------- */

test("invite: says how to get test money and what the deposit is", () => {
  const m = inviteMessage({ circleId: 31, members: 4, amount: "50 KUSD", round: "weekly" });
  assert.match(m, /^Join our savings circle on Kitty! 4 of us, 50 KUSD a week, and the pot rotates/);
  assert.match(m, /https:\/\/kitty-nine-amber\.vercel\.app\/circle\/31/);
  assert.match(m, /set to Testnet/);
  assert.match(m, /New to Kitty\? Tap Get test money first\./);
  assert.match(m, /Then tap Join: it takes a 50 KUSD deposit that comes back at the end\. Test money only\./);
  assert.doesNotMatch(m, /contract/i);
  assert.match(inviteMessage({ circleId: 1, members: 2, amount: "10 KUSD", round: "demo" }), /10 KUSD every 2 minutes/);
});

/* ---------- name drafts: refused before any network call ---------- */

async function refused(p: Promise<unknown>, re: RegExp) {
  await assert.rejects(p, (e: unknown) => e instanceof NamesError && re.test(e.message));
}

test("drafts: bad input is refused without touching the database", async () => {
  const org = addr();
  const m = [addr(), addr(), addr()];
  await refused(createDraft({ organizer: "GBAD", members: m, names: ["A", null, null] }), /organizer/);
  await refused(createDraft({ organizer: org, members: [m[0]], names: ["A"] }), /2 to 20/);
  await refused(createDraft({ organizer: org, members: Array.from({ length: 21 }, addr), names: [] }), /2 to 20/);
  await refused(createDraft({ organizer: org, members: [m[0], m[0]], names: ["A", "B"] }), /twice/);
  await refused(createDraft({ organizer: org, members: m, names: ["A"] }), /one name/);
  await refused(createDraft({ organizer: org, members: m, names: ["A", 5, null] }), /one name/);
  await refused(createDraft({ organizer: org, members: m, names: ["Aisha", "www.x", null] }), /./);
  await refused(createDraft({ organizer: org, members: m, names: [null, "", null] }), /no names/);
});

test("confirm: bad input is refused without touching the network", async () => {
  const hash = "a".repeat(64);
  const code = "A".repeat(32);
  await refused(confirmNames({ circleId: -1, txHash: hash, code }), /circle/);
  await refused(confirmNames({ circleId: 1.5, txHash: hash, code }), /circle/);
  await refused(confirmNames({ circleId: "1", txHash: hash, code }), /circle/);
  await refused(confirmNames({ circleId: 1, txHash: "xyz", code }), /transaction/);
  await refused(confirmNames({ circleId: 1, txHash: hash, code: "short" }), /code/);
  await refused(confirmNames({ circleId: 1, txHash: hash, code: "A".repeat(31) + "!" }), /code/);
});

test("drafts: the members fingerprint depends on the exact turn order", () => {
  const [a, b] = [addr(), addr()];
  assert.equal(membersHash([a, b]), membersHash([a, b]));
  assert.notEqual(membersHash([a, b]), membersHash([b, a]));
});
