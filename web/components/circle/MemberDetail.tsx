"use client";

import { useEffect, useState } from "react";
import { nameOf } from "@/lib/try";
import { Check, Copy } from "lucide-react";
import type { CircleView } from "@/lib/kitty";
import { currentTurn, isEnded, memberStateLabel, memberTone } from "@/lib/circle-state";
import { formatKusd, formatKusdExact, shortAddress } from "@/lib/format";
import { Card, Chip } from "@/components/ui";

/** Details for the member picked on the ring. */
export function MemberDetail({ circle, turn, you = null }: { circle: CircleView; turn: number; you?: number | null }) {
  const m = circle.members[turn];
  const ended = isEnded(circle);
  const tone = memberTone(circle, m);
  const isTurn = currentTurn(circle) === turn;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(m.address);
      setCopied(true);
    } catch {
      /* Clipboard blocked: the full address is still in the tooltip. */
    }
  }

  const received = (() => {
    if (ended) return { label: "Got back", value: formatKusd(m.totalReceived), exact: m.totalReceived };
    if (m.received) return { label: "Got their pot", value: formatKusd(m.totalReceived), exact: m.totalReceived };
    const roundsAway = turn - circle.round;
    return {
      label: "Their pot",
      value: circle.status === "Forming" ? `Turn ${turn + 1}` : isTurn ? "This round" : `In ${roundsAway} round${roundsAway === 1 ? "" : "s"}`,
      exact: null,
    };
  })();

  return (
    <Card aria-label={`${nameOf(circle, turn)} details`} aria-live="polite" className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-medium tracking-[-0.02em] text-espresso">{nameOf(circle, turn)}</h3>
            {you === turn && (
              <span className="inline-flex h-[18px] items-center rounded-full bg-espresso px-1.5 text-[10px] leading-none font-medium text-white">
                You
              </span>
            )}
            <Chip tone={isTurn ? "accent" : "neutral"}>
              {isTurn ? (you === turn ? "Your turn now" : "Their turn now") : `Turn ${turn + 1}`}
            </Chip>
          </div>
          <p className="mt-1 font-mono text-[12px] text-muted" title={m.address}>
            {shortAddress(m.address)}
          </p>
        </div>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Address copied" : `Copy ${nameOf(circle, turn)}'s address`}
          className="flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-card text-muted transition-colors duration-200 hover:border-line-strong hover:text-espresso"
        >
          {copied ? <Check className="size-4 text-paid-ink" strokeWidth={2} /> : <Copy className="size-4" strokeWidth={1.6} />}
        </button>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3.5 border-t border-line pt-4">
        <Fact wide label={ended ? "Record" : circle.status === "Forming" ? "Deposit" : "This round"}>
          <Chip tone={tone} dot>
            {memberStateLabel(circle, m)}
          </Chip>
        </Fact>
        <Fact label={received.label}>
          <span title={received.exact !== null ? formatKusdExact(received.exact) : undefined}>{received.value}</span>
        </Fact>
        {ended ? (
          <Fact label="Put in">
            <span title={formatKusdExact(m.totalPaidIn)}>{formatKusd(m.totalPaidIn)}</span>
          </Fact>
        ) : (
          <Fact label="Deposit left">{formatKusd(m.deposit)}</Fact>
        )}
        <Fact label="Missed payments">{m.missedCount === 0 ? "None" : m.missedCount}</Fact>
      </dl>
    </Card>
  );
}

function Fact({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="tabular mt-1 text-[14px] font-medium text-espresso">{children}</dd>
    </div>
  );
}
