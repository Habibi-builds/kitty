import { Check } from "lucide-react";
import { nameOf } from "@/lib/try";
import type { CircleView } from "@/lib/kitty";
import { currentTurn, isEnded, pot, turnFee } from "@/lib/circle-state";
import { formatKusd, formatPercent } from "@/lib/format";
import { Card, Row } from "@/components/ui";

/** Where the money is: this round's pot, the protection pool, and each turn's fee. */
export function MoneyCard({ circle }: { circle: CircleView }) {
  const ended = isEnded(circle);
  const turn = currentTurn(circle);

  return (
    <Card aria-labelledby="money-title" className="p-5 sm:p-6">
      <h2 id="money-title" className="text-[14px] font-medium tracking-[-0.01em] text-espresso">
        Pot and pool
      </h2>

      <dl className="mt-2 divide-y divide-line">
        <Row label={ended ? "Pot each round" : "This round’s pot"} value={formatKusd(pot(circle))} />
        <Row label="Protection pool" value={formatKusd(circle.pool)} />
        <Row label="Each member pays per round" value={formatKusd(circle.contribution)} />
        <Row label="Deposit per member" value={formatKusd(circle.contribution)} />
      </dl>

      <h3 className="mt-6 text-[13px] font-medium text-espresso">Fee on each turn</h3>
      <p className="mt-1 max-w-[42ch] text-[12px] leading-relaxed text-muted">
        Taken from the pot when a turn is paid out and added to the protection pool. Earlier turns pay
        more, so later turns are rewarded.
      </p>

      <ol className="-mx-3 mt-3 space-y-1">
        {circle.feesBps.map((bps, i) => {
          const isTurn = turn === i;
          const done = circle.members[i]?.received;
          return (
            <li
              key={i}
              aria-current={isTurn ? "step" : undefined}
              className={`flex min-h-10 items-center justify-between gap-3 rounded-full px-3 text-[13px] ${
                isTurn ? "bg-terracotta-tint" : ""
              }`}
            >
              <span className={`flex items-center gap-2 ${isTurn ? "font-medium text-terracotta-ink" : "text-muted"}`}>
                <span className="tabular w-[52px] shrink-0">Turn {i + 1}</span>
                <span className={isTurn ? "" : "text-espresso"}>{nameOf(circle, i)}</span>
                {done && (
                  <span className="flex items-center gap-1 text-[12px] text-paid-ink">
                    <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
                    paid out
                  </span>
                )}
              </span>
              <span className="tabular shrink-0 text-right text-espresso">
                <span className="text-muted">{formatPercent(bps)}</span>
                <span className="mx-1.5 text-line-strong" aria-hidden="true">·</span>
                {formatKusd(turnFee(circle, i))}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
