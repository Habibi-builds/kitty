/**
 * Sentences about a circle that both the website and the Telegram bot use,
 * so the two always say the same thing. Built from the numbers, so the prose
 * can never promise more than the figures show.
 */
import type { CircleView, MemberView } from "./kitty";
import { formatKusd, formatPercent } from "./format";
import { nameOf } from "./try";

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** What a member got back minus what they put in. */
export const net = (m: MemberView) => m.totalReceived - m.totalPaidIn;
const ZERO = BigInt(0);

/** The coverage card's sentence. */
export function coverageSentence(circle: CircleView): string {
  const receivedCount = circle.members.filter((m) => m.received).length;
  return receivedCount === 0
    ? "Nobody has been paid yet, so nothing is at risk."
    : `If members who already got paid stop paying, ${formatPercent(circle.coverageBps)} of what they still owe is covered.`;
}

/** Who came out behind or ahead, for an ended circle. */
export function outcomeSentences(circle: CircleView): string[] {
  const out: string[] = [];

  // Members who never missed but came out behind, grouped when equal.
  const behind = circle.members.filter((m) => m.missedCount === 0 && net(m) < ZERO);
  const sameShape =
    behind.length > 1 &&
    // Compare as displayed: a 1-unit rounding remainder must not split the group.
    behind.every(
      (m) =>
        formatKusd(m.totalPaidIn) === formatKusd(behind[0].totalPaidIn) &&
        formatKusd(m.totalReceived) === formatKusd(behind[0].totalReceived),
    );
  if (sameShape) {
    out.push(
      `${joinNames(behind.map((m) => nameOf(circle, m.turn)))} each got back ${formatKusd(behind[0].totalReceived)} of the ${formatKusd(behind[0].totalPaidIn)} they put in.`,
    );
  } else {
    for (const m of behind) {
      out.push(`${nameOf(circle, m.turn)} got back ${formatKusd(m.totalReceived)} of the ${formatKusd(m.totalPaidIn)} they put in.`);
    }
  }

  // Members who missed payments and still came out ahead.
  for (const m of circle.members.filter((x) => x.missedCount > 0 && net(x) > ZERO)) {
    out.push(`${nameOf(circle, m.turn)} left with ${formatKusd(net(m))} more than they put in.`);
  }
  return out;
}

/**
 * How a completed circle closed, following the contract's rules:
 * a missed payment is covered from that member's own deposit first, and the
 * protection pool is shared among members who never missed, or among
 * everyone if every member missed at least once.
 */
export function completedSentence(circle: CircleView): string {
  const n = circle.members.length;
  const missed = circle.members.filter((m) => m.missedCount > 0);
  const clean = circle.members.filter((m) => m.missedCount === 0);
  const parts = [`All ${n} turns were paid out.`];
  if (missed.length === 0) {
    parts.push("Nobody missed a payment, so everyone got their deposit back and the protection pool was shared equally.");
    return parts.join(" ");
  }
  const who = joinNames(missed.map((m) => nameOf(circle, m.turn)));
  parts.push(
    `${who} missed ${missed.length === 1 ? "a payment" : "payments"}, covered first from ${missed.length === 1 ? "their own deposit" : "their own deposits"}; whatever was left of each deposit went back to its owner.`,
  );
  parts.push(
    clean.length === 0
      ? "Every member missed at least once, so the protection pool was shared equally among everyone."
      : `The protection pool was shared among the members who never missed: ${joinNames(clean.map((m) => nameOf(circle, m.turn)))}.`,
  );
  return parts.join(" ");
}

/** The two sentences for a circle that closed early (wound down). */
export function woundDownSentences(circle: CircleView): [string, string] {
  const nonPayers = circle.members.filter((m) => !m.paidThisRound).map((m) => nameOf(circle, m.turn));
  return [
    `In round ${circle.round + 1}, ${joinNames(nonPayers) || "a member"} didn\u2019t pay, and neither their deposit nor the protection pool could cover it. So the circle closed early.`,
    "What it still held was shared by rule among the members who never missed, in proportion to what each was still owed.",
  ];
}
