"use client";

import { Clock, Hourglass, CircleCheck } from "lucide-react";
import type { CircleView } from "@/lib/kitty";
import { allPaid, deadlines, readyToPayOut } from "@/lib/circle-state";
import { durationLabel, formatDuration } from "@/lib/format";
import { Chip, LiveBadge, StatusPill } from "@/components/ui";
import { useNowSecs } from "@/lib/use-circle";

export function CircleHeader({
  circle,
  reconnecting,
  sample = false,
  you = null,
}: {
  circle: CircleView;
  reconnecting: boolean;
  sample?: boolean;
  /** Turn index of the connected wallet, if it is a member. */
  you?: number | null;
}) {
  const n = circle.members.length;
  const active = circle.status === "Active";
  const now = useNowSecs(active);

  const progress =
    circle.status === "Forming"
      ? `${circle.joinedCount} of ${n} joined`
      : circle.status === "Active"
        ? `Round ${circle.round + 1} of ${n}`
        : circle.status === "Completed"
          ? `All ${n} rounds done`
          : `Stopped in round ${circle.round + 1} of ${n}`;

  return (
    <header className="flex flex-col items-center text-center">
      {sample ? (
        <Chip tone="pending" dot>
          Sample data, not on the network
        </Chip>
      ) : (
        <LiveBadge>Live on Stellar testnet</LiveBadge>
      )}
      <h1 className="mt-4 text-[40px] leading-[1.05] font-medium tracking-[var(--tracking-display)] text-espresso sm:text-[52px]">
        {sample ? "Sample circle" : `Circle #${circle.id}`}
      </h1>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <StatusPill status={circle.status} />
        <Chip>
          <span className="tabular">{progress}</span>
        </Chip>
        {active && you !== null && circle.round === you && (
          <Chip tone="accent" dot>
            Your turn
          </Chip>
        )}
        {reconnecting && (
          <Chip tone="pending" dot>
            Reconnecting
          </Chip>
        )}
      </div>
      {active && <Countdowns circle={circle} now={now} />}
    </header>
  );
}

function Countdowns({ circle, now }: { circle: CircleView; now: number }) {
  const { roundEnd, graceEnd } = deadlines(circle);
  const ready = readyToPayOut(circle, now);

  if (ready) {
    return (
      <p className="mt-3 flex items-center gap-1.5 text-[13px] text-paid-ink">
        <CircleCheck className="size-4" strokeWidth={1.8} aria-hidden="true" />
        {allPaid(circle)
          ? "Everyone has paid. This round can be paid out now."
          : "Time is up. This round can be paid out now."}
      </p>
    );
  }

  const roundLeft = roundEnd - now;
  const graceLeft = graceEnd - now;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2" role="timer" aria-live="off">
      {roundLeft > 0 ? (
        <Chip icon={<Clock className="size-3.5" strokeWidth={1.8} aria-hidden="true" />}>
          <span>
            Round closes in{" "}
            <span className="tabular" aria-label={durationLabel(roundLeft)}>
              {formatDuration(roundLeft)}
            </span>
          </span>
        </Chip>
      ) : (
        <Chip tone="pending" icon={<Clock className="size-3.5" strokeWidth={1.8} aria-hidden="true" />}>
          Round closed
        </Chip>
      )}
      <Chip
        tone={roundLeft > 0 ? "neutral" : "pending"}
        icon={<Hourglass className="size-3.5" strokeWidth={1.8} aria-hidden="true" />}
      >
        <span>
          Late payments close in{" "}
          <span className="tabular" aria-label={`${durationLabel(graceLeft)} from now`}>
            {formatDuration(graceLeft)}
          </span>
        </span>
      </Chip>
    </div>
  );
}
