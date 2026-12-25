/**
 * "Try a 3-minute circle": the parts both the browser and the server use.
 * Nothing secret lives here.
 *
 * A try circle is recognised from the chain alone: it was organised by the
 * try organizer, and seats 2 and 3 belong to the two helpers.
 */
import { config } from "./config";
import type { CircleView } from "./kitty";
import { allPaid, deadlines, isEnded } from "./circle-state";
import { memberName } from "./format";

export function isTryCircle(c: Pick<CircleView, "organizer" | "members">): boolean {
  return (
    c.organizer === config.try.organizer &&
    c.members.length === 3 &&
    c.members[1].address === config.try.helperA &&
    c.members[2].address === config.try.helperB
  );
}

/**
 * A member's name: the one the organizer gave them, else "Helper A" /
 * "Helper B" in try circles, else "Member N".
 */
export function nameOf(c: Pick<CircleView, "organizer" | "members" | "names">, turn: number): string {
  const given = c.names?.[turn];
  if (given) return given;
  if (isTryCircle(c)) {
    if (turn === 1) return "Helper A";
    if (turn === 2) return "Helper B";
  }
  return memberName(turn);
}

/**
 * The ?try= link token: "<skip 0|1>.<signature>". The browser only reads the
 * first character (to word the guide); the server checks the signature before
 * letting the choice change what a helper does.
 */
export function readSkip(token: string | null | undefined): boolean {
  return !!token && token.startsWith("1.");
}

/** In a skip circle, Helper A (turn 2) takes their pot in round 2, then skips round 3. */
export const SKIP_ROUND = 2; // 0-based: round 3
export const SKIPPER = 1; // Helper A

/**
 * One plain sentence for where a try circle is right now, from the visitor's
 * point of view. `you` is true when the connected wallet is the visitor.
 */
export function tryGuide(c: CircleView, skip: boolean, you: boolean, nowSecs: number): string {
  const visitor = c.members[0];
  const [, a, b] = c.members;
  const amount = "100 KUSD";

  if (c.status === "Forming") {
    if (!a.joined || !b.joined) return "Helpers are joining…";
    if (!visitor.joined) {
      return you
        ? `Join to start: your ${amount} deposit starts the circle.`
        : "Waiting for Member 1 to join and start the circle.";
    }
  }
  if (isEnded(c)) return "Done. See what everyone put in and got back below.";
  if (c.status !== "Active") return "";

  const r = c.round;
  const recipient = nameOf(c, r);
  const skipping = skip && r === SKIP_ROUND && !c.members[SKIPPER].paidThisRound;

  if (!visitor.paidThisRound) {
    if (you && nowSecs >= deadlines(c).graceEnd) {
      return `Round ${r + 1}: time is up, but the helpers wait for you. Pay ${amount} to keep the circle going.`;
    }
    if (r === 0) return you ? `Round 1: your turn. Pay ${amount}, and the pot comes to you.` : `Round 1: Member 1's turn.`;
    if (skipping) {
      return `Round 3: ${recipient}'s turn. Pay ${amount}. Helper A got paid in round 2 and is now skipping, so watch their deposit cover it.`;
    }
    return you ? `Round ${r + 1}: ${recipient}'s turn. Pay ${amount}.` : `Round ${r + 1}: ${recipient}'s turn.`;
  }

  if (skipping) {
    const left = Math.max(0, deadlines(c).graceEnd - nowSecs);
    return left > 0
      ? "Helper A got paid and then skipped. When late payments close, watch their deposit cover it so Helper B still gets the full pot."
      : "Helper A got paid and then skipped. Their deposit covers it now, so Helper B still gets the full pot…";
  }
  if (!allPaid(c)) return "Helpers are paying…";
  return r === 0 && you ? "Everyone has paid. Paying the pot out to you…" : `Everyone has paid. Paying the pot out to ${recipient}…`;
}
