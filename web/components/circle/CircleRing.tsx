"use client";

import { useRef, type KeyboardEvent } from "react";
import { nameOf } from "@/lib/try";
import { Check } from "lucide-react";
import type { CircleView } from "@/lib/kitty";
import { currentTurn, isEnded, memberStateLabel, memberTone, pot, type MemberTone } from "@/lib/circle-state";
import { formatKusd } from "@/lib/format";

const VIEW = 400;
const CENTER = VIEW / 2;
const RADIUS = 150;

const pointTone: Record<MemberTone, string> = {
  paid: "bg-paid-tint border-paid text-paid-ink",
  pending: "bg-card border-dashed border-pending-mark text-pending-ink",
  missed: "bg-missed-tint border-missed text-missed-ink",
  idle: "bg-card border-dashed border-line-strong text-muted",
};

function angleOf(i: number, n: number) {
  return -Math.PI / 2 + (i * 2 * Math.PI) / n;
}

/**
 * The Circle: every member as a point on a thin ring, in turn order,
 * starting at the top and going clockwise. A cocoa arc traces the rounds
 * already paid out; the current turn carries a terracotta halo.
 */
export function CircleRing({
  circle,
  selected,
  onSelect,
  you = null,
}: {
  circle: CircleView;
  selected: number;
  onSelect: (turn: number) => void;
  /** Turn index of the connected wallet, if it is a member. */
  you?: number | null;
}) {
  const n = circle.members.length;
  const turn = currentTurn(circle);
  const ended = isEnded(circle);
  const settled = circle.status === "Completed" ? n : circle.round;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const pointSize = n <= 8 ? 40 : n <= 12 ? 34 : 28;

  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    let next = i;
    if (step) next = (i + step + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    onSelect(next);
    buttons.current[next]?.focus();
  }

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[420px]">
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="absolute inset-0 size-full" aria-hidden="true">
        {/* Faint inner guide */}
        <circle cx={CENTER} cy={CENTER} r={RADIUS - 46} fill="none" stroke="var(--color-line)" strokeWidth="1" />
        {/* The ring, drawn in once */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke="var(--color-line-strong)"
          strokeWidth="1.25"
          pathLength={1}
          className="ring-draw"
          style={{ ["--ring-length" as string]: 1 }}
          transform={`rotate(-90 ${CENTER} ${CENTER})`}
        />
        {/* Rounds already paid out */}
        {settled > 0 && (
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke="var(--color-cocoa)"
            strokeWidth="2"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray={`${Math.min(settled, n) / n} 1`}
            transform={`rotate(-90 ${CENTER} ${CENTER})`}
            className="transition-[stroke-dasharray] duration-700 ease-[var(--ease-out-expo)]"
          />
        )}
        {/* Tick marks between turns */}
        {circle.members.map((_, i) => {
          const a = angleOf(i + 0.5, n);
          return (
            <line
              key={i}
              x1={CENTER + (RADIUS - 4) * Math.cos(a)}
              y1={CENTER + (RADIUS - 4) * Math.sin(a)}
              x2={CENTER + (RADIUS + 4) * Math.cos(a)}
              y2={CENTER + (RADIUS + 4) * Math.sin(a)}
              stroke="var(--color-line-strong)"
              strokeWidth="1"
            />
          );
        })}
      </svg>

      {/* Centre */}
      <div className="absolute inset-[24%] flex flex-col items-center justify-center text-center">
        <RingCentre circle={circle} />
      </div>

      {/* Members */}
      <div role="group" aria-label="Members in turn order">
        {circle.members.map((m, i) => {
          const a = angleOf(i, n);
          const left = ((CENTER + RADIUS * Math.cos(a)) / VIEW) * 100;
          const top = ((CENTER + RADIUS * Math.sin(a)) / VIEW) * 100;
          const tone = memberTone(circle, m);
          const isTurn = turn === i;
          const isSelected = selected === i;
          const isYou = you === i;
          const label = [
            `${nameOf(circle, i)}${isYou ? " (you)" : ""}, turn ${i + 1}`,
            isTurn ? "their turn now" : null,
            memberStateLabel(circle, m),
            m.received ? "already received their pot" : null,
            !ended && m.missedCount > 0 ? `missed ${m.missedCount} before` : null,
          ]
            .filter(Boolean)
            .join(". ");

          return (
            <button
              key={m.address}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              aria-label={label}
              aria-pressed={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelect(i)}
              onMouseEnter={() => onSelect(i)}
              onFocus={() => onSelect(i)}
              onKeyDown={(e) => onKey(e, i)}
              className="group absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
              style={{ left: `${left}%`, top: `${top}%` }}
            >
              {isTurn && (
                <span
                  aria-hidden="true"
                  className="absolute rounded-full border border-terracotta/60 bg-terracotta-tint/70"
                  style={{ width: pointSize + 16, height: pointSize + 16 }}
                />
              )}
              <span
                aria-hidden="true"
                className={`relative flex items-center justify-center rounded-full border-[1.5px] text-[13px] font-medium tabular transition-[transform,box-shadow,background-color,border-color] duration-300 ease-[var(--ease-out-expo)] group-hover:scale-[1.06] ${pointTone[tone]} ${
                  isSelected ? "scale-[1.08] shadow-pop" : "shadow-[0_2px_8px_rgb(90_60_40/0.06)]"
                }`}
                style={{ width: pointSize, height: pointSize }}
              >
                {i + 1}
                {m.received && (
                  <span className="absolute -top-1 -right-1 flex size-[15px] items-center justify-center rounded-full bg-cocoa text-white ring-2 ring-card">
                    <Check className="size-[9px]" strokeWidth={3} />
                  </span>
                )}
                {!ended && m.missedCount > 0 && (
                  <span className="absolute -right-1 -bottom-1 flex size-[15px] items-center justify-center rounded-full bg-missed text-[9px] font-semibold text-white ring-2 ring-card">
                    {m.missedCount}
                  </span>
                )}
              </span>
              {isYou && <YouTag angle={a} pointSize={pointSize} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * "You" on the connected member's point, placed just outside the ring along
 * the point's own direction, so it never covers the badges or the turn halo.
 */
function YouTag({ angle, pointSize }: { angle: number; pointSize: number }) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Clear the halo (pointSize/2 + 8) plus half the tag's width or height.
  const d = pointSize / 2 + 11 + Math.abs(cos) * 15 + Math.abs(sin) * 9;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute flex h-[18px] -translate-x-1/2 -translate-y-1/2 items-center rounded-full bg-espresso px-1.5 text-[10px] leading-none font-medium tracking-[0.01em] text-white ring-2 ring-card"
      style={{ left: `calc(50% + ${(cos * d).toFixed(1)}px)`, top: `calc(50% + ${(sin * d).toFixed(1)}px)` }}
    >
      You
    </span>
  );
}

function RingCentre({ circle }: { circle: CircleView }) {
  const n = circle.members.length;
  const big = "tabular text-[30px] leading-none font-light tracking-[var(--tracking-display)] text-espresso sm:text-[36px]";
  const small = "mt-2 max-w-[16ch] text-[13px] leading-snug text-muted";

  if (circle.status === "Forming") {
    return (
      <>
        <p className={big}>
          {circle.joinedCount} of {n}
        </p>
        <p className={small}>have paid their deposit</p>
      </>
    );
  }
  if (isEnded(circle)) {
    const gotTurn = circle.members.filter((m) => m.received).length;
    return (
      <>
        <p className={big}>
          {gotTurn} of {n}
        </p>
        <p className={small}>got their turn</p>
      </>
    );
  }
  return (
    <>
      <p className={big}>
        {formatKusd(pot(circle)).replace(" KUSD", "")}
        <span className="ml-1 text-[14px] font-normal tracking-normal text-muted">KUSD</span>
      </p>
      <p className={small}>
        goes to <span className="font-medium text-terracotta-ink">{nameOf(circle, circle.round)}</span>
      </p>
    </>
  );
}
