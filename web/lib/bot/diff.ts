/**
 * What changed in a circle between two reads, and which reminder is due.
 *
 * The bot keeps the last state it saw of each followed circle. Each tick it
 * reads the circle again and compares. Everything here is a pure function,
 * so the same inputs always give the same events (which is what makes a
 * repeated tick safe: the events map to fixed message keys, see engine.ts).
 *
 * Rounds may advance more than once between two reads (short try rounds, or
 * a tick that was skipped). That still works: each member receives the pot
 * only in their own round, so the change in a member's total received is
 * exactly that round's payout.
 */
import type { CircleView } from "@/lib/kitty";
import { allPaid, deadlines, isEnded } from "@/lib/circle-state";
import type { ReminderKind } from "./words";

export type CircleEvent =
  | { type: "started" }
  | { type: "paidOut"; round: number; amount: bigint }
  | { type: "covered"; round: number; turn: number; from: "deposit" | "deposit-and-pool" | "pool" | "unknown" }
  | { type: "roundStarted"; round: number }
  | { type: "ended" };

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const ZERO = BigInt(0);

/**
 * What the recipient of round `r` is paid when that round is paid out,
 * worked out the way the contract does it (settle, steps 1b and 2), from the
 * circle's state just before. Total received can't be used for this: when the
 * last round is paid out, the circle also returns everyone's deposits and
 * shares out the pool, and that counts as received too.
 *
 * `paid` says whether the recipient paid their own share that round; if not,
 * their deposit (then the pool) covers it first, which changes what they net.
 */
export function payoutOf(before: CircleView, r: number, paid: boolean): bigint {
  const c = before.contribution;
  const m = before.members[r];
  let deposit = m.deposit;
  let debt = m.poolDebt;
  if (!paid) {
    const fromDeposit = min(deposit, c);
    deposit -= fromDeposit;
    debt += c - fromDeposit;
  }
  const pot = c * BigInt(before.members.length);
  const fee = (pot * BigInt(before.feesBps[r] ?? 0)) / BigInt(10_000);
  let remaining = pot - fee;
  remaining -= min(debt, remaining); // repays what the pool covered for them
  const gap = c - deposit;
  if (gap > ZERO) remaining -= min(gap, remaining); // tops their deposit back up
  return remaining;
}

export function diffCircle(old: CircleView | null, cur: CircleView): CircleEvent[] {
  // First sight of a circle: nothing to announce, it becomes the baseline.
  if (!old || old.members.length !== cur.members.length) return [];
  // An older read than what we saw (RPC nodes can lag): ignore it.
  if (cur.ledger && old.ledger && cur.ledger < old.ledger) return [];
  if (isEnded(old)) return [];

  const events: CircleEvent[] = [];
  const wasForming = old.status === "Forming";
  if (wasForming && cur.status !== "Forming") events.push({ type: "started" });

  // Rounds that were paid out in between: old.round .. cur.round - 1.
  const fromRound = wasForming ? 0 : old.round;
  const singleSettle = !wasForming && cur.round - old.round === 1;
  for (let r = fromRound; r < cur.round; r++) {
    // Missed payments covered in this round (only knowable per round when one settle happened).
    if (singleSettle) {
      for (const m of cur.members) {
        const before = old.members[m.turn];
        if (m.missedCount > before.missedCount) {
          // The contract covers from the member's own deposit first, then the pool.
          const fromDeposit = before.deposit >= old.contribution ? "all" : before.deposit > BigInt(0) ? "some" : "none";
          events.push({
            type: "covered",
            round: r,
            turn: m.turn,
            from: fromDeposit === "all" ? "deposit" : fromDeposit === "some" ? "deposit-and-pool" : "pool",
          });
        }
      }
    }
    // Exact when this is the one round paid out since the last read (the
    // usual case); for older rounds in a jump, assume the recipient paid.
    const exact = !wasForming && r === old.round;
    const amount = payoutOf(old, r, exact ? old.members[r].paidThisRound || cur.members[r].missedCount === old.members[r].missedCount : true);
    events.push({ type: "paidOut", round: r, amount });
  }
  if (!singleSettle && !wasForming) {
    // Several rounds at once: say who was covered, without guessing where from.
    for (const m of cur.members) {
      if (m.missedCount > old.members[m.turn].missedCount && cur.status !== "WoundDown") {
        events.push({ type: "covered", round: cur.round - 1, turn: m.turn, from: "unknown" });
      }
    }
  }

  if (cur.status === "Active" && (wasForming || cur.round > old.round)) {
    events.push({ type: "roundStarted", round: cur.round });
  }
  if (isEnded(cur)) events.push({ type: "ended" });
  return events;
}

/* ---------- reminders ---------- */

/** Rounds shorter than this get only the "time's up" reminder. */
export const SHORT_ROUND_SECS = 10 * 60;

export interface ReminderTime {
  kind: ReminderKind;
  at: number;
}

/**
 * When this round's reminders fall, scaled to its length:
 * - halfway through (rounds of 10 minutes or more),
 * - near the end: the last tenth of the round, but at most an hour before,
 * - when time is up, if there is a late-payment window after it.
 */
export function reminderTimes(c: CircleView): ReminderTime[] {
  const { roundEnd } = deadlines(c);
  const out: ReminderTime[] = [];
  if (c.roundSecs >= SHORT_ROUND_SECS) {
    out.push({ kind: "half", at: c.roundStart + Math.floor(c.roundSecs / 2) });
    out.push({ kind: "soon", at: roundEnd - Math.min(Math.floor(c.roundSecs / 10), 3_600) });
  }
  if (c.graceSecs > 0) out.push({ kind: "late", at: roundEnd });
  return out;
}

/**
 * The reminder due now, if any: the latest one whose time has come. Earlier
 * ones that were missed (a chat that followed late, a slow tick) are skipped
 * rather than sent out of date. Nothing once everyone has paid or the
 * late-payment window has closed.
 */
export function dueReminder(c: CircleView, now: number): ReminderKind | null {
  if (c.status !== "Active" || allPaid(c)) return null;
  if (now >= deadlines(c).graceEnd) return null;
  let due: ReminderKind | null = null;
  for (const r of reminderTimes(c)) if (now >= r.at) due = r.kind;
  return due;
}
