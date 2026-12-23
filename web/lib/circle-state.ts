import type { CircleView, MemberView } from "./kitty";

export const isEnded = (c: CircleView) => c.status === "Completed" || c.status === "WoundDown";

/** The tone a member's point and chips use. */
export type MemberTone = "paid" | "pending" | "missed" | "idle";

/**
 * What one member's point means right now.
 * - Forming: deposit in (paid) or not joined yet (idle).
 * - Active: paid this round or not yet (pending).
 * - Ended: never missed (paid) or missed at least once (missed).
 */
export function memberTone(c: CircleView, m: MemberView): MemberTone {
  if (c.status === "Forming") return m.joined ? "paid" : "idle";
  if (isEnded(c)) return m.missedCount > 0 ? "missed" : "paid";
  return m.paidThisRound ? "paid" : "pending";
}

export function memberStateLabel(c: CircleView, m: MemberView): string {
  if (c.status === "Forming") return m.joined ? "Deposit paid" : "Hasn't joined yet";
  if (isEnded(c)) {
    if (c.status === "WoundDown" && !m.paidThisRound) return "Didn't pay the last round";
    return m.missedCount > 0 ? `Missed ${m.missedCount} payment${m.missedCount === 1 ? "" : "s"}` : "Never missed";
  }
  return m.paidThisRound ? "Paid this round" : "Not paid yet";
}

/** Index of the member whose turn it is, or null when there is no current turn. */
export function currentTurn(c: CircleView): number | null {
  if (c.status === "Active") return c.round;
  return null;
}

export interface Deadlines {
  roundEnd: number;
  graceEnd: number;
}

export function deadlines(c: CircleView): Deadlines {
  const roundEnd = c.roundStart + c.roundSecs;
  return { roundEnd, graceEnd: roundEnd + c.graceSecs };
}

export const pot = (c: CircleView) => c.contribution * BigInt(c.members.length);

export function turnFee(c: CircleView, turn: number): bigint {
  return (pot(c) * BigInt(c.feesBps[turn] ?? 0)) / BigInt(10_000);
}

export const allPaid = (c: CircleView) => c.members.every((m) => m.paidThisRound);

/** True when anyone may close the round and pay out now. */
export function readyToPayOut(c: CircleView, nowSecs: number): boolean {
  if (c.status !== "Active") return false;
  return allPaid(c) || nowSecs >= deadlines(c).graceEnd;
}
