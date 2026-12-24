import { useId } from "react";
import { nameOf } from "@/lib/try";
import { completedSentence, net, outcomeSentences, woundDownSentences } from "@/lib/circle-words";
import type { CircleView } from "@/lib/kitty";
import { formatKusd, formatKusdExact, shortAddress } from "@/lib/format";
import { Card, Chip } from "@/components/ui";

/** A calm account of how an ended circle closed and where the money went. */
export function EndedSummary({ circle }: { circle: CircleView }) {
  const wound = circle.status === "WoundDown";
  const woundText = woundDownSentences(circle);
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
          <p>{woundText[0]}</p>
          <p>{woundText[1]}</p>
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
                {diff === BigInt(0) ? "Even" : formatKusd(diff, { signed: true })}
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
