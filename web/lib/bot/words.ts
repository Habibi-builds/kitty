/**
 * Everything the bot says about a circle. Pure functions of the circle's
 * state and the time: no network, no storage, so they are easy to test.
 *
 * Tone: plain and friendly, like the website. Members are named the way the
 * site names them ("Member 3", "Helper A" in try circles), never "You".
 */
import type { CircleView } from "@/lib/kitty";
import { config } from "@/lib/config";
import { allPaid, deadlines, pot } from "@/lib/circle-state";
import { formatKusd } from "@/lib/format";
import { nameOf } from "@/lib/try";
import { completedSentence, coverageSentence, joinNames, outcomeSentences, woundDownSentences } from "@/lib/circle-words";
import type { LinkButton, OutMessage } from "./messenger";

export const circleUrl = (id: number) => `${config.siteUrl}/circle/${id}`;

/** "Pay now" while someone still owes this round, otherwise "Open circle". */
export function circleButton(c: CircleView): LinkButton {
  const owing = (c.status === "Active" && !allPaid(c)) || (c.status === "Forming" && c.joinedCount < c.members.length);
  return { label: owing ? "Pay now" : "Open circle", url: circleUrl(c.id) };
}

const names = (c: CircleView, pick: (i: number) => boolean) =>
  c.members.filter((m) => pick(m.turn)).map((m) => nameOf(c, m.turn));

/**
 * Time left, in coarse steps so the live status message changes rarely:
 * "about 3 days", "about 5 hours", "about 40 minutes", "a few minutes".
 */
export function roughly(secs: number): string {
  const s = Math.max(0, secs);
  const days = s / 86_400;
  const hours = s / 3_600;
  const mins = s / 60;
  if (days >= 2) return `about ${Math.round(days)} days`;
  if (hours >= 2) return `about ${Math.round(hours)} hours`;
  if (mins >= 90) return "about an hour and a half";
  if (mins >= 50) return "about an hour";
  if (mins >= 15) return `about ${Math.round(mins / 10) * 10} minutes`;
  if (mins >= 5) return `about ${Math.round(mins / 5) * 5} minutes`;
  if (secs >= 90) return "a few minutes";
  if (secs >= 1) return "less than a minute";
  return "no time";
}

/** "1 member", "3 members" */
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The line under the payment lists: how long is left, or what happens next. */
function timeLine(c: CircleView, now: number): string {
  const { roundEnd, graceEnd } = deadlines(c);
  if (allPaid(c)) return `Everyone has paid. Paying out to ${nameOf(c, c.round)}…`;
  if (now < roundEnd) return `${roughly(roundEnd - now)} left to pay.`.replace(/^./, (x) => x.toUpperCase());
  if (now < graceEnd) return `Time's up. Late payments still count for ${roughly(graceEnd - now)}.`;
  return "Late payments have closed. Deposits cover anyone who didn't pay, and the round is being paid out.";
}

/* ---------- the live status message (one per round, edited in place) ---------- */

export function statusMessage(c: CircleView, now: number): OutMessage {
  const n = c.members.length;
  const lines: string[] = [];

  if (c.status === "Forming") {
    lines.push(`**Circle ${c.id}** · waiting to start`);
    lines.push(
      `${c.joinedCount} of ${n} members have joined. It starts once everyone has paid their deposit of ${formatKusd(c.contribution)}.`,
    );
    const joined = names(c, (i) => c.members[i].joined);
    const notYet = names(c, (i) => !c.members[i].joined);
    if (joined.length) lines.push(`Joined: ${joined.join(", ")}`);
    if (notYet.length) lines.push(`Not yet: ${notYet.join(", ")}`);
  } else if (c.status === "Active") {
    lines.push(`**Circle ${c.id} · Round ${c.round + 1} of ${n}**`);
    lines.push(`${nameOf(c, c.round)}'s turn: the pot is ${formatKusd(pot(c))}. Everyone pays ${formatKusd(c.contribution)}.`);
    const paid = names(c, (i) => c.members[i].paidThisRound);
    const notYet = names(c, (i) => !c.members[i].paidThisRound);
    lines.push(`Paid: ${paid.length ? paid.join(", ") : "nobody yet"}`);
    if (notYet.length) lines.push(`Not yet: ${notYet.join(", ")}`);
    lines.push(timeLine(c, now));
    lines.push(coverageSentence(c));
  } else {
    return summaryMessage(c);
  }
  return { text: lines.join("\n"), buttons: [circleButton(c)] };
}

/** The status message's last edit, once its round has been paid out. */
export function closedStatusMessage(c: CircleView, round: number, payout: bigint | null): OutMessage {
  const n = c.members.length;
  const who = nameOf(c, round);
  const text =
    payout === null
      ? `**Circle ${c.id} · Round ${round + 1} of ${n}** · done`
      : `**Circle ${c.id} · Round ${round + 1} of ${n}** · paid out\n${who} received ${formatKusd(payout)}.`;
  return { text, buttons: [circleButton(c)] };
}

/** The status message for a circle that was still forming, once it starts. */
export function startedStatusMessage(c: CircleView): OutMessage {
  return {
    text: `**Circle ${c.id}** · everyone joined\nAll ${c.members.length} deposits are in.`,
    buttons: [circleButton(c)],
  };
}

/* ---------- one-off messages ---------- */

export function roundStartedMessage(c: CircleView, now: number): OutMessage {
  const n = c.members.length;
  const { roundEnd } = deadlines(c);
  const first = c.round === 0 ? `**Circle ${c.id} has started.** ` : `**Circle ${c.id} · `;
  const head = c.round === 0 ? `**Round ${c.round + 1} of ${n}**` : `Round ${c.round + 1} of ${n}**`;
  return {
    text:
      `${first}${head} is open. ${nameOf(c, c.round)}'s turn: the pot is ${formatKusd(pot(c))}.\n` +
      `Everyone pays ${formatKusd(c.contribution)}, with ${roughly(roundEnd - now)} to do it.`,
    buttons: [circleButton(c)],
  };
}

export type ReminderKind = "half" | "soon" | "late";

export function reminderMessage(c: CircleView, kind: ReminderKind, now: number): OutMessage {
  const { roundEnd, graceEnd } = deadlines(c);
  const unpaid = joinNames(names(c, (i) => !c.members[i].paidThisRound));
  const round = `round ${c.round + 1} of circle ${c.id}`;
  let text: string;
  if (kind === "late") {
    text =
      `**Time's up for ${round}.** Still to pay: ${unpaid}.\n` +
      `Late payments count for ${roughly(graceEnd - now)} more. After that, deposits cover anyone who hasn't paid.`;
  } else {
    const left = roughly(roundEnd - now);
    text = kind === "half" ? `**Halfway through ${round}.** ${left} left. Still to pay: ${unpaid}.` : `**${left.replace(/^./, (x) => x.toUpperCase())} left in ${round}.** Still to pay: ${unpaid}.`;
  }
  return { text, buttons: [circleButton(c)] };
}

/** A reminder sent privately to someone whose linked wallet hasn't paid. */
export function personalReminderMessage(c: CircleView, turn: number, kind: ReminderKind, now: number): OutMessage {
  const { roundEnd, graceEnd } = deadlines(c);
  const who = nameOf(c, turn);
  const when =
    kind === "late"
      ? `Time's up, but late payments count for ${roughly(graceEnd - now)} more.`
      : `${roughly(roundEnd - now).replace(/^./, (x) => x.toUpperCase())} left.`;
  return {
    text: `**Reminder:** ${who} (your linked wallet) hasn't paid round ${c.round + 1} of circle ${c.id} yet. ${when} The payment is ${formatKusd(c.contribution)}.`,
    buttons: [{ label: "Pay now", url: circleUrl(c.id) }],
  };
}

export function payoutMessage(c: CircleView, round: number, amount: bigint): OutMessage {
  return {
    text: `**Circle ${c.id} · Round ${round + 1} paid out.** ${nameOf(c, round)} received ${formatKusd(amount)}.`,
    buttons: [circleButton(c)],
  };
}

export function coveredMessage(c: CircleView, turn: number, from: "deposit" | "deposit-and-pool" | "pool" | "unknown"): OutMessage {
  const who = nameOf(c, turn);
  const how =
    from === "deposit"
      ? "their deposit covered it"
      : from === "deposit-and-pool"
        ? "their deposit and the protection pool covered it"
        : from === "pool"
          ? "the protection pool covered it"
          : "it was covered from their deposit and the protection pool";
  return { text: `**Circle ${c.id}:** ${who} didn't pay; ${how}. The pot was paid out in full.`, buttons: [circleButton(c)] };
}

/** The final summary: the same honest sentences as the website. */
export function summaryMessage(c: CircleView): OutMessage {
  const lines: string[] = [];
  if (c.status === "WoundDown") {
    lines.push(`**Circle ${c.id} closed early.**`);
    lines.push(...woundDownSentences(c));
    const outcome = outcomeSentences(c);
    if (outcome.length) lines.push(outcome.join(" "));
  } else {
    lines.push(`**Circle ${c.id} is complete.**`);
    lines.push(completedSentence(c));
  }
  lines.push(
    c.members
      .map((m) => `${nameOf(c, m.turn)}: put in ${formatKusd(m.totalPaidIn)}, got back ${formatKusd(m.totalReceived)}`)
      .join("\n"),
  );
  return { text: lines.join("\n\n"), buttons: [{ label: "Open circle", url: circleUrl(c.id) }] };
}

/* ---------- replies to commands ---------- */

export const HELP: OutMessage = {
  text: [
    "**Kitty** keeps your savings circle up to date here: whose turn it is, who has paid, reminders before the deadline, and each payout.",
    "",
    "/link 24 · follow circle 24 in this chat",
    "/unlink · stop following",
    "/status · where the circle is now",
    "/mywallet G… · link your wallet, for /mypayout and private reminders",
    "/mypayout · your turn, your pot and your deposit",
    "",
    "In groups I only see messages that are commands for me, nothing else. I never need your secret key or recovery phrase, so never send them.",
  ].join("\n"),
  buttons: [{ label: "Open Kitty", url: config.siteUrl }],
};

export const SECRET_WARNING: OutMessage = {
  text:
    "**That looked like a Stellar secret key.** Kitty never needs it, and nothing was saved. I tried to delete your message; if it's still there, delete it yourself.\n\n" +
    "Anyone who saw it can move your money, so move your funds to a new wallet.",
};

export function payoutInfoMessage(c: CircleView, turn: number): OutMessage {
  const m = c.members[turn];
  const who = nameOf(c, turn);
  const lines = [`**Circle ${c.id}: ${who}** (your linked wallet)`];
  if (c.status === "Forming") {
    lines.push(m.joined ? "Your deposit is in. The circle hasn't started yet." : "You haven't joined yet.");
    lines.push(`Your turn is round ${turn + 1} of ${c.members.length}, with a pot of ${formatKusd(pot(c))}.`);
  } else if (c.status === "Active") {
    if (m.received) lines.push(`Your turn was round ${turn + 1}: you received ${formatKusd(m.totalReceived)}.`);
    else if (turn === c.round) lines.push(`It's your turn now: the pot of ${formatKusd(pot(c))} comes to you this round.`);
    else lines.push(`Your turn is round ${turn + 1} of ${c.members.length}, in ${plural(turn - c.round, "round")}. The pot is ${formatKusd(pot(c))}.`);
    lines.push(m.paidThisRound ? "You've paid this round." : `You haven't paid this round yet (${formatKusd(c.contribution)}).`);
  } else {
    lines.push(`This circle has ended. You put in ${formatKusd(m.totalPaidIn)} and got back ${formatKusd(m.totalReceived)}.`);
  }
  if (c.status !== "Completed" && c.status !== "WoundDown") {
    lines.push(`Deposit left: ${formatKusd(m.deposit)}${m.missedCount ? `, after ${plural(m.missedCount, "missed payment")}` : ""}.`);
  }
  return { text: lines.join("\n"), buttons: [circleButton(c)] };
}
