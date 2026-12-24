/**
 * Unit tests for the bot's circle logic: change detection, reminders,
 * wording, the no-duplicates rule, repeated and overlapping ticks, and
 * commands. No network: an in-memory store and a fake messenger.
 *
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import type { CircleView, MemberView } from "@/lib/kitty";
import { config } from "@/lib/config";
import { diffCircle, dueReminder, payoutOf } from "./diff";
import { runTick, shouldSettle, type TickDeps } from "./engine";
import { MessengerError, type ChatRef, type Messenger, type OutMessage } from "./messenger";
import type { ChatKind, FollowRow, MessageRecord, Store } from "./store";
import { containsSecretKey } from "./secrets";
import { handleUpdate, parseCommand } from "./commands";
import { coveredMessage, payoutMessage, roughly, statusMessage, summaryMessage } from "./words";

/* ---------- fixtures ---------- */

const K = BigInt(10) ** BigInt(7);
const kusd = (n: number) => BigInt(n) * K;
const T0 = 1_800_000_000;

function member(turn: number, over: Partial<MemberView> = {}): MemberView {
  return {
    address: Keypair.random().publicKey(),
    turn,
    joined: true,
    paidThisRound: false,
    received: false,
    deposit: kusd(100),
    poolDebt: BigInt(0),
    missedCount: 0,
    totalPaidIn: kusd(100),
    totalReceived: BigInt(0),
    ...over,
  };
}

function circle(over: Partial<CircleView> = {}, n = 3): CircleView {
  return {
    id: 7,
    status: "Active",
    organizer: Keypair.random().publicKey(),
    contribution: kusd(100),
    roundSecs: 86_400,
    graceSecs: 3_600,
    feesBps: Array(n).fill(0),
    members: Array.from({ length: n }, (_, i) => member(i)),
    joinedCount: n,
    round: 0,
    roundStart: T0,
    pool: BigInt(0),
    balance: kusd(100 * n),
    coverageBps: 10_000,
    ledger: 100,
    ...over,
  };
}

/** A copy with changes to some members. */
function next(c: CircleView, over: Partial<CircleView>, members: Record<number, Partial<MemberView>> = {}): CircleView {
  return {
    ...c,
    ledger: c.ledger + 1,
    ...over,
    members: c.members.map((m) => ({ ...m, ...(members[m.turn] ?? {}) })),
  };
}

const allPaidNow = (c: CircleView) => next(c, {}, Object.fromEntries(c.members.map((m) => [m.turn, { paidThisRound: true }])));

/** Round `r` paid out to member r (amount), next round open. */
function settled(c: CircleView, amount: bigint, members: Record<number, Partial<MemberView>> = {}): CircleView {
  const r = c.round;
  return next(
    c,
    { round: r + 1, roundStart: c.roundStart + c.roundSecs, status: r + 1 === c.members.length ? "Completed" : "Active" },
    {
      ...Object.fromEntries(c.members.map((m) => [m.turn, { paidThisRound: false }])),
      [r]: { received: true, totalReceived: c.members[r].totalReceived + amount, paidThisRound: false },
      ...members,
    },
  );
}

/* ---------- fakes ---------- */

class FakeMessenger implements Messenger {
  channel = "telegram" as const;
  sent: { chat: string; id: string; text: string }[] = [];
  edits: { chat: string; id: string; text: string }[] = [];
  removed: string[] = [];
  failNext: MessengerError | null = null;
  private n = 0;
  async send(chat: ChatRef, m: OutMessage) {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
    const id = String(++this.n);
    this.sent.push({ chat: chat.id, id, text: m.text });
    return id;
  }
  async edit(chat: ChatRef, id: string, m: OutMessage) {
    this.edits.push({ chat: chat.id, id, text: m.text });
  }
  async remove(chat: ChatRef, id: string) {
    this.removed.push(id);
    return true;
  }
  texts = () => this.sent.map((s) => s.text);
}

class FakeStore implements Store {
  locks = new Set<string>();
  chats = new Map<string, { kind: ChatKind; active: boolean }>();
  follows: { chat: string; circleId: number }[] = [];
  states = new Map<number, CircleView>();
  messages = new Map<string, MessageRecord>();
  wallets = new Map<string, string>();
  updates = new Set<number>();
  private mk = (chat: ChatRef, key: string) => `${chat.id}|${key}`;

  async tryLock(name: string) {
    if (this.locks.has(name)) return false;
    this.locks.add(name);
    return true;
  }
  async unlock(name: string) {
    this.locks.delete(name);
  }
  async upsertChat(chat: ChatRef, kind: ChatKind) {
    this.chats.set(chat.id, { kind, active: true });
  }
  async setChatActive(chat: ChatRef, active: boolean) {
    const c = this.chats.get(chat.id);
    if (c) c.active = active;
  }
  async moveChat() {}
  async follow(chat: ChatRef, circleId: number) {
    if (!this.follows.some((f) => f.chat === chat.id && f.circleId === circleId)) this.follows.push({ chat: chat.id, circleId });
  }
  async unfollow(chat: ChatRef, circleId: number | null) {
    const before = this.follows.length;
    this.follows = this.follows.filter((f) => !(f.chat === chat.id && (circleId === null || f.circleId === circleId)));
    return before - this.follows.length;
  }
  async chatFollows(chat: ChatRef) {
    return this.follows.filter((f) => f.chat === chat.id).map((f) => f.circleId);
  }
  async allFollows(): Promise<FollowRow[]> {
    return this.follows
      .filter((f) => this.chats.get(f.chat)?.active)
      .map((f) => ({ chat: { channel: "telegram", id: f.chat }, kind: this.chats.get(f.chat)!.kind, circleId: f.circleId }));
  }
  async circleStates(ids: number[]) {
    return new Map([...this.states].filter(([id]) => ids.includes(id)));
  }
  async saveCircleState(c: CircleView) {
    this.states.set(c.id, structuredClone(c));
  }
  async getMessages(chat: ChatRef, keys: string[]) {
    const out = new Map<string, MessageRecord>();
    for (const k of keys) {
      const r = this.messages.get(this.mk(chat, k));
      if (r) out.set(k, { ...r });
    }
    return out;
  }
  async claimMessage(chat: ChatRef, key: string) {
    if (this.messages.has(this.mk(chat, key))) return false;
    this.messages.set(this.mk(chat, key), { key, state: "sending", messageId: null, textHash: null });
    return true;
  }
  async recordSent(chat: ChatRef, key: string, messageId: string, textHash: string | null) {
    this.messages.set(this.mk(chat, key), { key, state: "sent", messageId, textHash });
  }
  async releaseMessage(chat: ChatRef, key: string) {
    this.messages.delete(this.mk(chat, key));
  }
  async setWallet(_c: string, userId: string, address: string | null) {
    if (address) this.wallets.set(userId, address);
    else this.wallets.delete(userId);
  }
  async getWallet(_c: string, userId: string) {
    return this.wallets.get(userId) ?? null;
  }
  async walletLinks(_c: string, addresses: string[]) {
    return [...this.wallets]
      .filter(([u, a]) => addresses.includes(a) && this.chats.get(u)?.kind === "private" && this.chats.get(u)?.active)
      .map(([userId, address]) => ({ userId, address }));
  }
  async firstSeen(id: number) {
    if (this.updates.has(id)) return false;
    this.updates.add(id);
    return true;
  }
  async tickSecret() {
    return "s";
  }
  async keepAlive() {}
  keys = () => [...this.messages.keys()].map((k) => k.split("|")[1]);
}

const GROUP: ChatRef = { channel: "telegram", id: "-100" };

function world(start: CircleView) {
  const store = new FakeStore();
  const messenger = new FakeMessenger();
  let chain = start;
  let clock = start.roundStart + 60;
  const settles: number[] = [];
  let settleResult: ((c: CircleView) => CircleView | null) | null = null;
  store.chats.set(GROUP.id, { kind: "group", active: true });
  store.follows.push({ chat: GROUP.id, circleId: start.id });
  const deps: TickDeps = {
    store,
    messenger,
    readCircles: async (ids) => new Map(ids.includes(chain.id) ? [[chain.id, chain]] : []),
    settle: async (c) => {
      settles.push(c.round);
      const after = settleResult ? settleResult(c) : null;
      if (after) chain = after;
      return after;
    },
    now: () => clock,
  };
  return {
    store,
    messenger,
    deps,
    settles,
    tick: () => runTick(deps),
    set: (c: CircleView) => (chain = c),
    get chain() {
      return chain;
    },
    at: (t: number) => (clock = t),
    onSettle: (f: (c: CircleView) => CircleView | null) => (settleResult = f),
  };
}

/* ---------- change detection ---------- */

test("first sight of a circle announces nothing", () => {
  assert.deepEqual(diffCircle(null, circle()), []);
});

test("a payment alone is not an event (it edits the status message)", () => {
  const a = circle();
  assert.deepEqual(diffCircle(a, next(a, {}, { 1: { paidThisRound: true } })), []);
});

test("forming → active: started and round 1 open", () => {
  const a = circle({ status: "Forming", joinedCount: 2 });
  const b = next(a, { status: "Active", joinedCount: 3 });
  assert.deepEqual(diffCircle(a, b).map((e) => e.type), ["started", "roundStarted"]);
});

test("a settled round: payout with the received amount, then the next round", () => {
  const a = allPaidNow(circle());
  const ev = diffCircle(a, settled(a, kusd(300)));
  assert.deepEqual(ev, [
    { type: "paidOut", round: 0, amount: kusd(300) },
    { type: "roundStarted", round: 1 },
  ]);
});

test("a missed payment covered by the member's own deposit", () => {
  const a = next(circle({ round: 1 }), {}, { 0: { paidThisRound: true, received: true }, 1: { paidThisRound: true } });
  const b = settled(a, kusd(300), { 2: { missedCount: 1, deposit: BigInt(0) } });
  const ev = diffCircle(a, b);
  assert.deepEqual(ev[0], { type: "covered", round: 1, turn: 2, from: "deposit" });
});

test("a missed payment covered partly by the pool when the deposit was short", () => {
  const a = next(circle({ round: 1 }), {}, { 0: { paidThisRound: true }, 1: { paidThisRound: true }, 2: { deposit: kusd(40) } });
  const b = settled(a, kusd(300), { 2: { missedCount: 1, deposit: BigInt(0), poolDebt: kusd(60) } });
  assert.equal(diffCircle(a, b).find((e) => e.type === "covered")?.type === "covered" && (diffCircle(a, b)[0] as { from: string }).from, "deposit-and-pool");
});

test("two rounds between reads: both payouts, covered without guessing the source", () => {
  const a = circle();
  const mid = settled(allPaidNow(a), kusd(300));
  const b = settled(mid, kusd(290), { 2: { missedCount: 1 } });
  const ev = diffCircle(a, b);
  assert.deepEqual(
    ev.filter((e) => e.type === "paidOut").map((e) => (e.type === "paidOut" ? [e.round, e.amount] : null)),
    [
      [0, kusd(300)],
      [1, kusd(300)],
    ],
  );
  assert.ok(ev.some((e) => e.type === "covered" && e.from === "unknown"));
});

test("the last round's payout leaves out the deposits and pool returned at the end", () => {
  const a = allPaidNow(circle({ round: 2, pool: kusd(9) }));
  // The contract also returns deposits and pool shares on the last pay-out, which count as received.
  const b = settled(a, kusd(300 + 100 + 3), { 0: { totalReceived: kusd(403) }, 1: { totalReceived: kusd(403) } });
  const paid = diffCircle(a, b).find((e) => e.type === "paidOut");
  assert.deepEqual(paid, { type: "paidOut", round: 2, amount: kusd(300) });
});

test("payouts follow the contract: turn fee, and a recipient who missed their own round", () => {
  const withFee = allPaidNow(circle({ feesBps: [400, 0, 0] }));
  assert.equal(payoutOf(withFee, 0, true), kusd(288)); // 300 minus 4%
  // Missed their own round: their deposit covers it, then the pot tops it back up.
  assert.equal(payoutOf(circle(), 0, false), kusd(200));
});

test("the last round completes the circle: payout then ended, no new round", () => {
  const a = allPaidNow(circle({ round: 2 }));
  const ev = diffCircle(a, settled(a, kusd(300)));
  assert.deepEqual(ev.map((e) => e.type), ["paidOut", "ended"]);
});

test("wound down: ended, and no 'covered' claim for payments that couldn't be covered", () => {
  const a = circle({ round: 1 });
  const b = next(a, { status: "WoundDown" }, { 2: { missedCount: 1 } });
  assert.deepEqual(diffCircle(a, b).map((e) => e.type), ["ended"]);
});

test("an older read than the saved one is ignored", () => {
  const a = circle({ ledger: 200 });
  assert.deepEqual(diffCircle(a, settled(a, kusd(1)) && { ...settled(a, kusd(1)), ledger: 150 }), []);
});

/* ---------- reminders ---------- */

test("reminders for a one-day round: halfway, near the end, time's up", () => {
  const c = circle();
  const end = T0 + 86_400;
  assert.equal(dueReminder(c, T0 + 100), null);
  assert.equal(dueReminder(c, T0 + 43_200), "half");
  assert.equal(dueReminder(c, end - 3_600), "soon"); // last tenth, capped at 1 hour
  assert.equal(dueReminder(c, end), "late");
  assert.equal(dueReminder(c, end + 3_600), null); // late payments closed
});

test("a 10-hour round's 'near the end' is its last tenth (1 hour)… and a 2-hour round's is 12 minutes", () => {
  const c = circle({ roundSecs: 7_200 });
  assert.equal(dueReminder(c, T0 + 7_200 - 720 - 1), "half");
  assert.equal(dueReminder(c, T0 + 7_200 - 720), "soon");
});

test("short rounds (try circles) get only the time's-up reminder", () => {
  const c = circle({ roundSecs: 60, graceSecs: 30 });
  assert.equal(dueReminder(c, T0 + 30), null);
  assert.equal(dueReminder(c, T0 + 60), "late");
});

test("no reminders once everyone has paid", () => {
  assert.equal(dueReminder(allPaidNow(circle()), T0 + 86_400), null);
});

/* ---------- the tick: no duplicates, safe repeats ---------- */

test("one status message per round, edited in place as payments arrive", async () => {
  const w = world(circle());
  await w.tick();
  await w.tick();
  assert.equal(w.messenger.sent.length, 1, "first tick posts the status message once");
  assert.equal(w.messenger.edits.length, 0, "nothing changed, nothing edited");
  w.set(next(w.chain, {}, { 1: { paidThisRound: true } }));
  await w.tick();
  await w.tick();
  assert.equal(w.messenger.sent.length, 1, "a payment never posts a new message");
  assert.equal(w.messenger.edits.length, 1, "it edits the status message once");
  assert.match(w.messenger.edits[0].text, /Paid: Member 2/);
});

test("a payout is announced once, however often the tick runs", async () => {
  const w = world(circle());
  await w.tick();
  w.set(settled(allPaidNow(w.chain), kusd(300)));
  for (let i = 0; i < 5; i++) await w.tick();
  const t = w.messenger.texts();
  assert.equal(t.filter((x) => /Round 1 paid out/.test(x)).length, 1);
  assert.equal(t.filter((x) => /Round 2 of 3\*\* is open/.test(x)).length, 1);
  assert.equal(t.filter((x) => /Round 2 of 3\*\*\n/.test(x)).length, 1, "one new status message for round 2");
  assert.ok(w.messenger.edits.some((e) => /Round 1 of 3\*\* · paid out\nMember 1 received 300 KUSD/.test(e.text)));
});

test("a tick that finds the lock taken does nothing", async () => {
  const w = world(circle());
  w.store.locks.add("tick");
  const r = await w.tick();
  assert.equal(r.ran, false);
  assert.equal(w.messenger.sent.length, 0);
});

test("two ticks sharing a store never send the same message twice", async () => {
  const w = world(circle());
  await w.tick();
  w.set(settled(allPaidNow(w.chain), kusd(300)));
  // A second engine, same store and chain, as if a tick overlapped.
  await Promise.all([runTick(w.deps), runTick({ ...w.deps })]);
  await runTick(w.deps);
  assert.equal(w.messenger.texts().filter((x) => /Round 1 paid out/.test(x)).length, 1);
});

test("a failed send is retried on the next tick, and then only once", async () => {
  const w = world(circle());
  await w.tick();
  w.set(settled(allPaidNow(w.chain), kusd(300)));
  w.messenger.failNext = new MessengerError({ kind: "other", detail: "network" });
  await w.tick();
  await w.tick();
  await w.tick();
  assert.equal(w.messenger.texts().filter((x) => /Round 1 paid out/.test(x)).length, 1);
});

test("a chat that removed the bot stops getting messages", async () => {
  const w = world(circle());
  w.messenger.failNext = new MessengerError({ kind: "gone" });
  await w.tick();
  assert.equal(w.store.chats.get(GROUP.id)?.active, false);
  await w.tick();
  assert.equal(w.messenger.sent.length, 0);
});

test("each reminder is sent once, and missed earlier ones aren't sent late", async () => {
  const w = world(circle());
  w.at(T0 + 86_400 - 1_000); // past halfway and inside the last hour already
  await w.tick();
  await w.tick();
  const t = w.messenger.texts();
  assert.equal(t.filter((x) => /left in round 1/.test(x)).length, 1, "the 'near the end' reminder, once");
  assert.equal(t.filter((x) => /Halfway/.test(x)).length, 0, "the stale halfway one is skipped");
  w.at(T0 + 86_400);
  await w.tick();
  await w.tick();
  assert.equal(w.messenger.texts().filter((x) => /Time's up for round 1/.test(x)).length, 1);
});

test("private reminders go once to a linked wallet that hasn't paid", async () => {
  const w = world(circle());
  const person: ChatRef = { channel: "telegram", id: "555" };
  w.store.chats.set(person.id, { kind: "private", active: true });
  w.store.wallets.set(person.id, w.chain.members[2].address);
  w.at(T0 + 86_400);
  await w.tick();
  await w.tick();
  const mine = w.messenger.sent.filter((s) => s.chat === person.id);
  assert.equal(mine.length, 1);
  assert.match(mine[0].text, /Member 3 \(your linked wallet\) hasn't paid round 1/);
});

test("the bot pays out a ready round once and announces it in the same tick", async () => {
  const w = world(allPaidNow(circle()));
  w.onSettle((c) => settled(c, kusd(300)));
  await w.tick();
  assert.deepEqual(w.settles, [0]);
  assert.ok(w.messenger.texts().some((x) => /Round 1 paid out/.test(x)));
  await w.tick();
  assert.deepEqual(w.settles, [0], "not ready again: no second attempt");
});

test("pay out waits for the late-payment window (plus a margin) unless everyone paid", () => {
  const c = circle();
  const graceEnd = T0 + 86_400 + 3_600;
  assert.equal(shouldSettle(c, graceEnd), false);
  assert.equal(shouldSettle(c, graceEnd + 6), true);
  assert.equal(shouldSettle(allPaidNow(c), T0 + 10), true);
});

test("try circles: the bot never pays out while the visitor (Member 1) hasn't paid", () => {
  const c = circle({ organizer: config.try.organizer, roundSecs: 60, graceSecs: 30 });
  c.members[1].address = config.try.helperA;
  c.members[2].address = config.try.helperB;
  assert.equal(shouldSettle(c, T0 + 1_000), false);
  assert.equal(shouldSettle(next(c, {}, { 0: { paidThisRound: true } }), T0 + 1_000), true);
});

/* ---------- wording ---------- */

test("messages name members the site's way and never say 'You'", () => {
  const c = circle();
  const ended = settled(allPaidNow(circle({ round: 2 })), kusd(300));
  for (const m of [statusMessage(c, T0 + 10), payoutMessage(c, 0, kusd(300)), coveredMessage(c, 2, "deposit"), summaryMessage(ended)]) {
    assert.doesNotMatch(m.text, /\bYou\b/);
    assert.ok(m.buttons?.[0]?.url.endsWith(`/circle/${c.id}`), "every message has a button to the circle page");
  }
  const t = circle({ organizer: config.try.organizer });
  t.members[1].address = config.try.helperA;
  t.members[2].address = config.try.helperB;
  assert.match(coveredMessage(t, 1, "deposit").text, /^\*\*Circle 7:\*\* Helper A didn't pay; their deposit covered it/);
});

test("the summary uses the website's sentences", () => {
  const ended = settled(allPaidNow(circle({ round: 2 })), kusd(300));
  assert.match(summaryMessage(ended).text, /All 3 turns were paid out\. Nobody missed a payment/);
});

test("time left is shown in coarse steps, so the status message rarely changes", () => {
  assert.equal(roughly(3 * 86_400), "about 3 days");
  assert.equal(roughly(5 * 3_600 + 100), "about 5 hours");
  assert.equal(roughly(41 * 60), "about 40 minutes");
  assert.equal(roughly(45), "less than a minute");
});

/* ---------- secrets and commands ---------- */

test("spots real secret keys (even lower case), not addresses or look-alikes", () => {
  const kp = Keypair.random();
  assert.equal(containsSecretKey(`my key ${kp.secret()} thanks`), true);
  assert.equal(containsSecretKey(kp.secret().toLowerCase()), true);
  assert.equal(containsSecretKey(kp.publicKey()), false);
  assert.equal(containsSecretKey("S" + "A".repeat(55)), false, "right shape, wrong checksum");
});

test("commands for this bot parse; commands for other bots are ignored", () => {
  assert.deepEqual(parseCommand("/link@usekittybot 24"), { cmd: "link", args: ["24"] });
  assert.deepEqual(parseCommand("/status"), { cmd: "status", args: [] });
  assert.equal(parseCommand("/link@otherbot 24"), null);
});

function commandDeps() {
  const store = new FakeStore();
  const messenger = new FakeMessenger();
  const c = circle({ id: 24 });
  const deps = { store, messenger, readCircle: async () => c, now: () => T0 + 10 };
  let n = 0;
  const say = (chat: { id: number; type: "private" | "group" }, text: string, from = 9) =>
    handleUpdate({ update_id: ++n, message: { message_id: 100 + n, from: { id: from }, chat, text } }, deps);
  return { store, messenger, c, deps, say };
}

test("/link follows the circle and posts its status; Telegram retries are ignored", async () => {
  const { store, messenger, deps } = commandDeps();
  const u = { update_id: 1, message: { message_id: 5, from: { id: 9 }, chat: { id: -100, type: "group" as const }, text: "/link 24" } };
  await handleUpdate(u, deps);
  await handleUpdate(u, deps); // the same update again
  assert.deepEqual(await store.chatFollows(GROUP), [24]);
  assert.equal(messenger.sent.length, 2, "confirmation + status, once");
  assert.ok(store.states.has(24), "the first state becomes the baseline");
});

test("in groups, non-command messages are ignored and nothing is stored", async () => {
  const { store, messenger, say } = commandDeps();
  await say({ id: -100, type: "group" }, `hello ${Keypair.random().secret()}`);
  assert.equal(messenger.sent.length, 0);
  assert.equal(store.chats.size, 0);
});

test("a secret key in a DM or in /mywallet is deleted, warned about, never stored", async () => {
  const { store, messenger, say } = commandDeps();
  await say({ id: 9, type: "private" }, Keypair.random().secret());
  await say({ id: -100, type: "group" }, `/mywallet ${Keypair.random().secret()}`);
  assert.equal(messenger.removed.length, 2);
  assert.equal(messenger.texts().filter((t) => /looked like a Stellar secret key/.test(t)).length, 2);
  assert.equal(store.wallets.size, 0);
});

test("/mywallet links a public address, unverified, and /mypayout uses it", async () => {
  const { store, messenger, c, say } = commandDeps();
  await say({ id: -100, type: "group" }, "/link 24");
  await say({ id: -100, type: "group" }, `/mywallet ${c.members[1].address}`);
  assert.equal(store.wallets.get("9"), c.members[1].address);
  assert.match(messenger.texts().at(-1)!, /can't check that it's yours/);
  await say({ id: -100, type: "group" }, "/mypayout");
  assert.match(messenger.texts().at(-1)!, /Circle 24: Member 2/);
});
