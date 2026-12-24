"use client";

import { use, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Check } from "lucide-react";
import { useCircle, useNowSecs } from "@/lib/use-circle";
import { currentTurn, isEnded, memberTone } from "@/lib/circle-state";
import { useWallet } from "@/lib/wallet";
import { config } from "@/lib/config";
import { samples } from "@/lib/fixtures";
import type { CircleView } from "@/lib/kitty";
import { Card, Chip } from "@/components/ui";
import { CircleHeader } from "./CircleHeader";
import { CircleRing } from "./CircleRing";
import { MemberDetail } from "./MemberDetail";
import { CoverageCard } from "./CoverageCard";
import { MoneyCard } from "./MoneyCard";
import { EndedSummary } from "./EndedSummary";
import { CircleNotFound, CircleOffline, CircleSkeleton } from "./CircleStates";
import { useActionRun, YourPart } from "./YourPart";
import { TryGuide, useTryTicks } from "./TryGuide";
import { isTryCircle, readSkip } from "@/lib/try";
import { loadTryToken, saveTryToken } from "@/lib/try-links";

const DEV = process.env.NODE_ENV === "development";

export function CircleScreen({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = use(params);
  const sample = DEV ? samples[rawId] : undefined;
  const id = !sample && /^\d+$/.test(rawId) && Number(rawId) <= 0xffffffff ? Number(rawId) : null;
  const { data, error, loading, updatedAt, refresh } = useCircle(id);
  const [sampleData] = useState(() => sample?.() ?? null);

  if (sampleData) return <CircleLoaded circle={sampleData} reconnecting={false} updatedAt={null} refresh={refresh} sample />;
  if (id === null) return <CircleNotFound id={rawId} />;
  if (!data) {
    if (error?.kind === "not-found") return <CircleNotFound id={rawId} />;
    if (error) return <CircleOffline onRetry={refresh} />;
    if (loading) return <CircleSkeleton />;
    return <CircleSkeleton />;
  }
  return <CircleLoaded circle={data} reconnecting={!!error} updatedAt={updatedAt} refresh={refresh} />;
}

function CircleLoaded({
  circle,
  reconnecting,
  updatedAt,
  refresh,
  sample = false,
}: {
  circle: CircleView;
  reconnecting: boolean;
  updatedAt: number | null;
  refresh: () => void;
  sample?: boolean;
}) {
  const ended = isEnded(circle);
  const wallet = useWallet();
  const nowSecs = useNowSecs(circle.status === "Active");
  // The connected wallet's place in this circle (sample data never matches a wallet).
  const youIndex = !sample && wallet.address ? circle.members.findIndex((m) => m.address === wallet.address) : -1;
  const you = youIndex >= 0 ? youIndex : null;
  const run = useActionRun(circle.id, wallet.address, refresh);
  // Ended circles have nothing left to do; sample data is never on the network.
  const showYourPart = !ended && !sample;
  const yourPart = showYourPart && <YourPart circle={circle} wallet={wallet} nowSecs={nowSecs} run={run} />;

  // Try circles: the ?try= link token (or the one this browser remembered)
  // words the guide and lets the helpers honour the skip choice.
  const isTry = !sample && isTryCircle(circle);
  const urlToken = useSearchParams().get("try");
  const [storedToken] = useState(() => (isTry ? loadTryToken(circle.id) : null));
  const token = isTry ? (urlToken ?? storedToken) : null;
  useEffect(() => {
    if (isTry && urlToken) saveTryToken(circle.id, urlToken);
  }, [isTry, urlToken, circle.id]);
  useTryTicks(circle.id, token, isTry && !ended, refresh);
  const [selected, setSelected] = useState<number>(() => currentTurn(circle) ?? 0);
  const safeSelected = Math.min(selected, circle.members.length - 1);

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
      <CircleHeader circle={circle} reconnecting={reconnecting} sample={sample} you={you} />
      {isTry && <TryGuide circle={circle} skip={readSkip(token)} you={you === 0} nowSecs={nowSecs} />}

      <div className="mt-10 grid items-start gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-7">
          {/* On phones, what you can do comes first; on desktop it leads the side column. */}
          {yourPart && <div className="lg:hidden">{yourPart}</div>}
          <Card aria-labelledby="ring-title" className="p-5 sm:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="ring-title" className="text-[14px] font-medium tracking-[-0.01em] text-espresso">
                The circle
              </h2>
              <p className="text-[12px] text-muted">In turn order, clockwise from the top. Pick a member for details.</p>
            </div>
            <div className="mt-4 sm:mt-6">
              <CircleRing circle={circle} selected={safeSelected} onSelect={setSelected} you={you} />
            </div>
            <Legend circle={circle} />
          </Card>

          {/* On phones, an ended circle explains itself before any one member's record. */}
          {ended && (
            <div className="lg:hidden">
              <EndedSummary circle={circle} />
            </div>
          )}

          <MemberDetail circle={circle} turn={safeSelected} you={you} />
        </div>

        <div className="flex flex-col gap-5 lg:col-span-5">
          {yourPart && <div className="hidden lg:block">{yourPart}</div>}
          {ended ? (
            <div className="hidden lg:block">
              <EndedSummary circle={circle} />
            </div>
          ) : (
            <CoverageCard circle={circle} />
          )}
          <MoneyCard circle={circle} />
        </div>
      </div>

      <Footer updatedAt={updatedAt} sample={sample} />
    </div>
  );
}

function Legend({ circle }: { circle: CircleView }) {
  const ended = isEnded(circle);
  const n = circle.members.length;
  const count = (tone: string) => circle.members.filter((m) => memberTone(circle, m) === tone).length;
  const received = circle.members.filter((m) => m.received).length;
  const missedBefore = circle.members.filter((m) => m.missedCount > 0).length;
  const settled = circle.status === "Completed" ? n : circle.status === "Forming" ? 0 : circle.round;

  const toneItems =
    circle.status === "Forming"
      ? [
          { tone: "paid" as const, label: "deposit paid", n: count("paid") },
          { tone: "idle" as const, label: "not joined yet", n: count("idle") },
        ]
      : ended
        ? [
            { tone: "paid" as const, label: "never missed", n: count("paid") },
            { tone: "missed" as const, label: "missed a payment", n: count("missed") },
          ]
        : [
            { tone: "paid" as const, label: "paid this round", n: count("paid") },
            { tone: "pending" as const, label: "not paid yet", n: count("pending") },
            { tone: "missed" as const, label: "missed before", n: missedBefore },
          ];

  return (
    <ul className="mt-4 flex flex-wrap justify-center gap-1.5" aria-label="Key">
      {toneItems.map((it) => (
        <li key={it.label}>
          <Chip tone={it.tone} dot>
            <span className="tabular">{it.n}</span> {it.label}
          </Chip>
        </li>
      ))}
      {circle.status !== "Forming" && (
        <li>
          <Chip
            icon={
              <span aria-hidden="true" className="flex size-3.5 items-center justify-center rounded-full bg-cocoa text-white">
                <Check className="size-2" strokeWidth={3.5} />
              </span>
            }
          >
            <span className="tabular">{received}</span> {ended ? "got their turn" : "already received"}
          </Chip>
        </li>
      )}
      {settled > 0 && (
        <li>
          <Chip
            icon={
              <svg aria-hidden="true" width="14" height="6" viewBox="0 0 14 6">
                <path d="M1 5 Q7 0 13 5" fill="none" stroke="var(--color-cocoa)" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            }
          >
            <span className="tabular">{settled}</span> {settled === 1 ? "turn" : "turns"} paid out
          </Chip>
        </li>
      )}
    </ul>
  );
}

function Footer({ updatedAt, sample }: { updatedAt: number | null; sample: boolean }) {
  const time = updatedAt
    ? new Date(updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : null;
  return (
    <footer className="mt-10 flex flex-col items-center gap-2 text-center text-[12px] text-muted sm:flex-row sm:justify-center sm:gap-4">
      <p>
        {sample
          ? "Sample data for reviewing this screen. Nothing here is on the Stellar network."
          : `Read live from the Stellar test network${time ? `, last checked ${time}` : ""}. Updates every 10 seconds.`}
      </p>
      {!sample && (
        <a
          href={`https://stellar.expert/explorer/testnet/contract/${config.kittyContractId}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-espresso underline decoration-line-strong hover:decoration-espresso"
        >
          See every payment on the public record
          <ArrowUpRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
        </a>
      )}
    </footer>
  );
}
