import { ShieldCheck } from "lucide-react";
import type { CircleView } from "@/lib/kitty";
import { formatKusd, formatPercent } from "@/lib/format";
import { Card } from "@/components/ui";

/** "30% protected": a large thin arc and one plain sentence. */
export function CoverageCard({ circle }: { circle: CircleView }) {
  const pctText = formatPercent(circle.coverageBps); // e.g. "22.5%"
  const pctNumber = pctText.replace("%", "");
  const value = Math.min(1, Math.max(0, circle.coverageBps / 10_000));
  const receivedCount = circle.members.filter((m) => m.received).length;
  const theirDeposits = circle.members
    .filter((m) => m.received)
    .reduce((sum, m) => sum + m.deposit, BigInt(0));

  const sentence =
    receivedCount === 0
      ? "Nobody has been paid yet, so nothing is at risk."
      : `If members who already got paid stop paying, ${pctText} of what they still owe is covered.`;

  // Semicircle from left to right over the top.
  const arc = "M 20 120 A 100 100 0 0 1 220 120";

  return (
    <Card aria-labelledby="coverage-title" className="p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-muted" strokeWidth={1.6} aria-hidden="true" />
        <h2 id="coverage-title" className="text-[14px] font-medium tracking-[-0.01em] text-espresso">
          Protection
        </h2>
      </div>

      <div className="relative mx-auto mt-4 w-full max-w-[280px]">
        <svg
          viewBox="0 0 240 132"
          className="w-full"
          role="img"
          aria-label={`${pctText} protected`}
        >
          <path d={arc} fill="none" stroke="var(--color-line)" strokeWidth="4" strokeLinecap="round" />
          <path
            d={arc}
            fill="none"
            stroke="var(--color-cocoa)"
            strokeWidth="4"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray={`${value} 1`}
            className="transition-[stroke-dasharray] duration-700 ease-[var(--ease-out-expo)]"
          />
        </svg>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
          <p className="tabular text-[44px] leading-none font-light tracking-[var(--tracking-display)] text-espresso">
            {pctNumber}
            <span className="text-[22px] text-muted">%</span>
          </p>
          <p className="mt-1.5 text-[13px] text-muted">protected</p>
        </div>
      </div>

      <p className="mx-auto mt-5 max-w-[34ch] text-center text-[13px] leading-relaxed text-muted">{sentence}</p>

      {receivedCount > 0 && (
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-center">
          <div>
            <dt className="text-[12px] text-muted">Their deposits left</dt>
            <dd className="tabular mt-1 text-[14px] font-medium text-espresso">{formatKusd(theirDeposits)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Protection pool</dt>
            <dd className="tabular mt-1 text-[14px] font-medium text-espresso">{formatKusd(circle.pool)}</dd>
          </div>
        </dl>
      )}
    </Card>
  );
}
