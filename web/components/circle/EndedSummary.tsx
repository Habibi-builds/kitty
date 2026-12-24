import { useId } from "react";
import { nameOf } from "@/lib/try";
import type { CircleView, MemberView } from "@/lib/kitty";
import { formatKusd, formatKusdExact, shortAddress } from "@/lib/format";
import { Card, Chip } from "@/components/ui";

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const net = (m: MemberView) => m.totalReceived - m.totalPaidIn;
const ZERO = BigInt(0);

/**
 * Outcome sentences built from the numbers, so the prose can never promise
 * more than the rows below it show.
 */
function outcomeSentences(circle: CircleView): string[] {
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
function completedSentence(circle: CircleView): string {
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

/** A calm account of how an ended circle closed and where the money went. */
export function EndedSummary({ circle }: { circle: CircleView }) {
  const wound = circle.status === "WoundDown";
  const nonPayers = circle.members.filter((m) => !m.paidThisRound).map((m) => nameOf(circle, m.turn));
  const outcome = outcomeSentences(circle);
  // Rendered twice (phone and desktop placements), so the heading id must be unique.
  const titleId = useId();

  return (
    <Card aria-labelledby={titleId} className="p-5 sm:p-6">
      <h2 id={titleId} className="text-[14px] font-medium tracking-[-0.01em] text-espresso">
        What happened
      </h2>

      {wound ? (
        <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-muted">
          <p>
            In round {circle.round + 1}, {joinNames(nonPayers) || "a member"} didn&rsquo;t pay, and neither
            their deposit nor the protection pool could cover it. So the circle closed early.
          </p>
          <p>
            What it still held was shared by rule among the members who never missed, in proportion to what
            each was still owed.
          </p>
          {outcome.length > 0 && <p className="text-espresso">{outcome.join(" ")}</p>}
        </div>
      ) : (
        <p className="mt-2 text-[13px] leading-relaxed text-muted">{completedSentence(circle)}</p>
      )}

      <ul className="mt-5 divide-y divide-line border-t border-line" aria-label="Money in and out per member">
        {circle.members.map((m) => {
          const diff = net(m);
          return (
            <li key={m.address} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-espresso">
                  {nameOf(circle, m.turn)}
                  {m.missedCount > 0 && (
                    <span className="ml-2 text-[12px] font-normal text-missed-ink">
                      missed {m.missedCount}
                    </span>
                  )}
                </p>
                <p className="tabular mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-muted">
                  <span className="whitespace-nowrap" title={formatKusdExact(m.totalPaidIn)}>
                    Put in {formatKusd(m.totalPaidIn)}
                  </span>
                  <span className="whitespace-nowrap" title={formatKusdExact(m.totalReceived)}>
                    Got back {formatKusd(m.totalReceived)}
                  </span>
                </p>
                <p className="sr-only">{shortAddress(m.address)}</p>
              </div>
              {/* Neutral on purpose: sage and clay mean paid and missed, not gain and loss. */}
              <Chip className="tabular" title={formatKusdExact(diff)}>
                {diff === ZERO ? "Even" : formatKusd(diff, { signed: true })}
              </Chip>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[12px] leading-relaxed text-muted">
        &ldquo;Got back&rdquo; includes each member&rsquo;s own payout and anything returned when the circle closed.
      </p>
    </Card>
  );
}
