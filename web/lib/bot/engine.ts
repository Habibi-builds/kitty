/**
 * The bot's tick: read every followed circle, tell each chat what changed,
 * send reminders that are due, keep one live status message per round, and
 * pay out rounds that are ready.
 *
 * Safe to repeat. Every message has a fixed key per chat (e.g. "payout:24:1"),
 * and a key is claimed in the store before the message is sent, so the same
 * message is never sent twice, even when two ticks overlap or one is retried.
 * If a send fails the key is given back and a later tick tries again. (If the
 * process dies between sending and recording, the message is not resent:
 * at most once, never twice.)
 */
import { createHash } from "node:crypto";
import type { CircleView } from "@/lib/kitty";
import { isEnded, readyToPayOut, deadlines, allPaid } from "@/lib/circle-state";
import { isTryCircle } from "@/lib/try";
import { MessengerError, type ChatRef, type Messenger, type OutMessage } from "./messenger";
import type { FollowRow, MessageRecord, Store } from "./store";
import { diffCircle, dueReminder, type CircleEvent } from "./diff";
import {
  closedStatusMessage,
  coveredMessage,
  payoutMessage,
  personalReminderMessage,
  reminderMessage,
  roundStartedMessage,
  startedStatusMessage,
  statusMessage,
  summaryMessage,
} from "./words";

export interface TickDeps {
  store: Store;
  messenger: Messenger;
  /** Read many circles at once; missing ones are left out. */
  readCircles: (ids: number[]) => Promise<Map<number, CircleView>>;
  /** Pay out a round. Returns the circle's new state, or null if nothing happened. */
  settle: (c: CircleView) => Promise<CircleView | null>;
  /** Unix seconds. */
  now: () => number;
}

export interface TickReport {
  ran: boolean;
  circles: number;
  sent: number;
  edited: number;
  settled: number[];
  errors: string[];
}

/** Longest a tick may hold the lock (the route's time limit is 60 s). */
const LOCK_SECS = 55;
/** At most this many pay-outs per tick, each one a transaction of ~5–10 s. */
const MAX_SETTLES = 3;
/**
 * Wait this long after the late-payment window closes before paying out:
 * the network's clock (ledger time) can trail ours by a few seconds.
 */
const SETTLE_MARGIN_SECS = 6;

/* ---------- message keys ---------- */

export function statusKey(c: CircleView): string {
  if (c.status === "Forming") return `status:${c.id}:forming`;
  if (isEnded(c)) return `status:${c.id}:ended`;
  return `status:${c.id}:${c.round}`;
}
const roundStatusKey = (id: number, round: number) => `status:${id}:${round}`;

export const hashOf = (m: OutMessage) =>
  createHash("sha256").update(JSON.stringify([m.text, m.buttons ?? []])).digest("base64url").slice(0, 16);

/* ---------- sending, with the claim-then-send rule ---------- */

class Outbox {
  sent = 0;
  edited = 0;
  errors: string[] = [];
  /**
   * Set when a message failed in a way worth retrying. The tick then keeps
   * the circle's old saved state, so the next tick sees the same change again
   * and re-sends what's missing (what was sent is skipped by its key).
   */
  retryWanted = false;
  /** Chats that asked us to slow down this tick: no more messages to them. */
  private paused = new Set<string>();

  constructor(private deps: Pick<TickDeps, "store" | "messenger">) {}

  private chatKey = (chat: ChatRef) => `${chat.channel}:${chat.id}`;

  private async failed(chat: ChatRef, e: unknown) {
    if (!(e instanceof MessengerError)) {
      this.retryWanted = true;
      this.errors.push(e instanceof Error ? e.message : String(e));
      return;
    }
    const f = e.failure;
    if (f.kind === "gone") {
      await this.deps.store.setChatActive(chat, false);
      return;
    }
    this.retryWanted = true;
    if (f.kind === "moved") await this.deps.store.moveChat(chat, f.newId);
    else if (f.kind === "slow-down") this.paused.add(this.chatKey(chat));
    else this.errors.push(e.message);
  }

  /** Send a message under `key`, unless that key was used before in this chat. */
  async once(chat: ChatRef, key: string, message: OutMessage): Promise<boolean> {
    if (this.paused.has(this.chatKey(chat))) return false;
    const { store, messenger } = this.deps;
    if (!(await store.claimMessage(chat, key))) return false;
    try {
      const id = await messenger.send(chat, message);
      await store.recordSent(chat, key, id, hashOf(message));
      this.sent++;
      return true;
    } catch (e) {
      await store.releaseMessage(chat, key).catch(() => {});
      await this.failed(chat, e);
      return false;
    }
  }

  /**
   * Keep the message under `key` showing `message`: send it if it was never
   * sent, edit it if its text changed, do nothing if it's already right.
   */
  async upsert(chat: ChatRef, key: string, message: OutMessage, known?: MessageRecord): Promise<void> {
    if (this.paused.has(this.chatKey(chat))) return;
    const { store, messenger } = this.deps;
    const rec = known ?? (await store.getMessages(chat, [key])).get(key);
    if (!rec) {
      await this.once(chat, key, message);
      return;
    }
    // Being sent by another tick right now, or already up to date.
    if (rec.state !== "sent" || !rec.messageId) return;
    const hash = hashOf(message);
    if (rec.textHash === hash) return;
    try {
      await messenger.edit(chat, rec.messageId, message);
      await store.recordSent(chat, key, rec.messageId, hash);
      this.edited++;
    } catch (e) {
      if (e instanceof MessengerError && e.failure.kind === "missing") {
        // Someone deleted it: post a fresh one under the same key.
        try {
          const id = await messenger.send(chat, message);
          await store.recordSent(chat, key, id, hash);
          this.sent++;
        } catch (e2) {
          await this.failed(chat, e2);
        }
        return;
      }
      await this.failed(chat, e);
    }
  }

  /** Edit the message under `key` only if it exists (never sends a new one). */
  async editIfSent(chat: ChatRef, key: string, message: OutMessage): Promise<void> {
    const rec = (await this.deps.store.getMessages(chat, [key])).get(key);
    if (rec) await this.upsert(chat, key, message, rec);
  }
}

/* ---------- one circle, for the chats that follow it ---------- */

async function tellChat(out: Outbox, chat: ChatRef, c: CircleView, events: CircleEvent[], now: number) {
  for (const ev of events) {
    switch (ev.type) {
      case "started":
        await out.editIfSent(chat, `status:${c.id}:forming`, startedStatusMessage(c));
        break;
      case "covered":
        await out.once(chat, `covered:${c.id}:${ev.round}:${ev.turn}`, coveredMessage(c, ev.turn, ev.from));
        break;
      case "paidOut":
        await out.editIfSent(chat, roundStatusKey(c.id, ev.round), closedStatusMessage(c, ev.round, ev.amount));
        await out.once(chat, `payout:${c.id}:${ev.round}`, payoutMessage(c, ev.round, ev.amount));
        break;
      case "roundStarted":
        await out.once(chat, `round:${c.id}:${ev.round}`, roundStartedMessage(c, now));
        break;
      case "ended":
        // A circle that closed early ends its last round's status message too.
        if (c.status === "WoundDown") await out.editIfSent(chat, roundStatusKey(c.id, c.round), closedStatusMessage(c, c.round, null));
        await out.once(chat, `summary:${c.id}`, summaryMessage(c));
        break;
    }
  }

  if (isEnded(c)) return;
  const reminder = dueReminder(c, now);
  if (reminder) await out.once(chat, `reminder:${c.id}:${c.round}:${reminder}`, reminderMessage(c, reminder, now));
  await out.upsert(chat, statusKey(c), statusMessage(c, now));
}

/** Private reminders for people whose linked wallet hasn't paid. */
async function remindPeople(deps: TickDeps, out: Outbox, c: CircleView, now: number) {
  const reminder = dueReminder(c, now);
  if (!reminder) return;
  const unpaid = c.members.filter((m) => !m.paidThisRound);
  const links = await deps.store.walletLinks(deps.messenger.channel, unpaid.map((m) => m.address));
  for (const link of links) {
    const turn = c.members.findIndex((m) => m.address === link.address);
    if (turn < 0) continue;
    const chat: ChatRef = { channel: deps.messenger.channel, id: link.userId };
    await out.once(chat, `you:${c.id}:${c.round}:${reminder}`, personalReminderMessage(c, turn, reminder, now));
  }
}

/** Whether the bot should pay this round out now. */
export function shouldSettle(c: CircleView, now: number): boolean {
  if (!readyToPayOut(c, now)) return false;
  if (!allPaid(c) && now < deadlines(c).graceEnd + SETTLE_MARGIN_SECS) return false;
  // Try circles: like the helpers, wait for the visitor (Member 1) to pay,
  // so a visitor who stepped away isn't paid out from under.
  if (isTryCircle(c) && !c.members[0].paidThisRound) return false;
  return true;
}

async function processCircle(deps: TickDeps, out: Outbox, old: CircleView | null, c: CircleView, chats: FollowRow[]) {
  const now = deps.now();
  const events = diffCircle(old, c);
  for (const f of chats) await tellChat(out, f.chat, c, events, now);
  if (!isEnded(c)) await remindPeople(deps, out, c, now);
}

/* ---------- the tick ---------- */

export async function runTick(deps: TickDeps): Promise<TickReport> {
  const report: TickReport = { ran: false, circles: 0, sent: 0, edited: 0, settled: [], errors: [] };
  if (!(await deps.store.tryLock("tick", LOCK_SECS))) return report;
  report.ran = true;
  const out = new Outbox(deps);
  try {
    const follows = await deps.store.allFollows();
    const byCircle = new Map<number, FollowRow[]>();
    for (const f of follows) byCircle.set(f.circleId, [...(byCircle.get(f.circleId) ?? []), f]);
    const ids = [...byCircle.keys()];
    const saved = await deps.store.circleStates(ids);
    // Ended circles never change again: skip reading them.
    const live = ids.filter((id) => !saved.get(id) || !isEnded(saved.get(id)!));
    const current = await deps.readCircles(live);

    let settles = 0;
    for (const id of live) {
      let c = current.get(id);
      if (!c) continue;
      report.circles++;
      const old = saved.get(id) ?? null;
      out.retryWanted = false;
      try {
        await processCircle(deps, out, old, c, byCircle.get(id)!);
        if (settles < MAX_SETTLES && shouldSettle(c, deps.now())) {
          settles++;
          const after = await deps.settle(c).catch((e: unknown) => {
            report.errors.push(`settle ${id}: ${e instanceof Error ? e.message : String(e)}`);
            return null;
          });
          if (after) {
            // The state read from the transaction has no names; they never change, so keep them.
            if (!after.names && c.names) after.names = c.names;
            report.settled.push(id);
            // Tell everyone straight away rather than on the next tick.
            await processCircle(deps, out, c, after, byCircle.get(id)!);
            c = after;
          }
        }
        // Keep the old state if something needs another try (see Outbox.retryWanted).
        if (!out.retryWanted || !old) await deps.store.saveCircleState(c);
      } catch (e) {
        report.errors.push(`circle ${id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    await deps.store.unlock("tick").catch(() => {});
  }
  report.sent = out.sent;
  report.edited = out.edited;
  report.errors.push(...out.errors);
  return report;
}

/** Used by /link and /status: show a chat the circle's live status message now. */
export async function showStatus(deps: Pick<TickDeps, "store" | "messenger" | "now">, chat: ChatRef, c: CircleView) {
  const out = new Outbox(deps);
  const key = statusKey(c);
  const message = isEnded(c) ? summaryMessage(c) : statusMessage(c, deps.now());
  const rec = (await deps.store.getMessages(chat, [key])).get(key);
  if (rec) {
    // Already posted in this chat: post a fresh copy below, so the person who
    // asked sees it without scrolling up. The newest copy is the one kept up
    // to date from now on.
    const id = await deps.messenger.send(chat, message);
    if (rec.state === "sent") await deps.store.recordSent(chat, key, id, hashOf(message));
    return;
  }
  await out.once(chat, key, message);
}
