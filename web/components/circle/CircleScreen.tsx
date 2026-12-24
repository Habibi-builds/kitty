"use client";

import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Check } from "lucide-react";
import { RenderClock, useCircle, useNowSecs, type InitialCircle } from "@/lib/use-circle";
import { currentTurn, isEnded, memberTone } from "@/lib/circle-state";
import { useWallet } from "@/lib/wallet";
import { config } from "@/lib/config";
import { samples } from "@/lib/fixtures";
import { parseCircleId, type CircleView } from "@/lib/kitty";
import { Card, Chip } from "@/components/ui";
import { CircleHeader as Header } from "./CircleHeader";
import { CircleRing as Ring } from "./CircleRing";
import { MemberDetail as Detail } from "./MemberDetail";
import { CoverageCard as Coverage } from "./CoverageCard";
import { MoneyCard as Money } from "./MoneyCard";
import { EndedSummary as Ended } from "./EndedSummary";
import { CircleNotFound, CircleOffline, CircleSkeleton } from "./CircleStates";
import { useActionRun, YourPart } from "./YourPart";
import { TelegramCard as Telegram } from "./TelegramCard";
import { TryGuide, useTryTicks } from "./TryGuide";
import { isTryCircle, readSkip } from "@/lib/try";
import { loadTryToken, saveTryToken } from "@/lib/try-links";
import { loadCachedCircleStable } from "@/lib/circle-cache";

const DEV = process.env.NODE_ENV === "development";

// Clicking an action changes only "Your part". These parts get the same props
// before and after a click, so memo lets React skip re-drawing them: that keeps
// the button's response quick on slow phones. They still update with the circle.
const CircleHeader = memo(Header);
const CircleRing = memo(Ring);
const MemberDetail = memo(Detail);
const CoverageCard = memo(Coverage);
const MoneyCard = memo(Money);
const EndedSummary = memo(Ended);
const TelegramCard = memo(Telegram);

/**
 * The circle page's content.
 *
 * `initial` is the server's read of the circle, rendered into the page's HTML
 * so it shows before any JavaScript runs; `serverNow` is the server's clock at
 * that moment. Without them (the server read failed), the browser shows its
 * last known copy, then reads fresh.
 */
export function CircleScreen({
  rawId,
  initial = null,
  serverNow = null,
}: {
  rawId: string;
  initial?: InitialCircle | null;
  serverNow?: number | null;
}) {
  const sample = DEV ? samples[rawId] : undefined;
  const id = sample ? null : parseCircleId(rawId);
  const { data, error, updatedAt, refresh, apply } = useCircle(id, initial);
  const [sampleData] = useState(() => sample?.() ?? null);

  let screen;
  if (sampleData) screen = <CircleLoaded circle={sampleData} reconnecting={false} updatedAt={null} refresh={refresh} apply={apply} sample />;
  else if (id === null) screen = <CircleNotFound id={rawId} />;
  else if (!data) {
    if (error?.kind === "not-found") screen = <CircleNotFound id={rawId} />;
    else if (error) screen = <CircleOffline onRetry={refresh} />;
    else screen = <CircleSkeleton />;
  } else screen = <CircleLoaded circle={data} reconnecting={!!error} updatedAt={updatedAt} refresh={refresh} apply={apply} />;
  return <RenderClock value={serverNow}>{screen}</RenderClock>;
}

/**
 * While the server reads a circle during an in-app navigation, show this
 * browser's last copy of it instead of a skeleton. Display only: the live
 * screen replaces it a moment later.
 */
export function CircleFallback() {
  // The id comes from the address bar, not from route params: params would
  // make this fallback wait for the server too, which defeats the point.
  // (React re-checks this right after the navigation updates the address.)
  const cached = useSyncExternalStore(noSubscribe, cachedForAddressBar, () => null);
  if (!cached) return <CircleSkeleton />;
  return (
    <div inert>
      <CircleLoaded circle={cached.circle} reconnecting={false} updatedAt={cached.at} refresh={noop} apply={noop} />
    </div>
  );
}

const noop = () => {};
const noSubscribe = () => noop;
function cachedForAddressBar() {
  const m = /^\/circle\/([^/]+)/.exec(window.location.pathname);
  const id = m ? parseCircleId(decodeURIComponent(m[1])) : null;
  return id === null ? null : loadCachedCircleStable(id);
}

function CircleLoaded({
  circle,
  reconnecting,
  updatedAt,
  refresh,
  apply,
  sample = false,
}: {
  circle: CircleView;
  reconnecting: boolean;
  updatedAt: number | null;
  refresh: () => void;
  apply: (c: CircleView) => void;
  sample?: boolean;
}) {
  const ended = isEnded(circle);
  const wallet = useWallet();
  const nowSecs = useNowSecs(circle.status === "Active");
  // The connected wallet's place in this circle (sample data never matches a wallet).
  const youIndex = !sample && wallet.address ? circle.members.findIndex((m) => m.address === wallet.address) : -1;
  const you = youIndex >= 0 ? youIndex : null;
  const run = useActionRun(circle.id, wallet.address, refresh, apply);
  // Ended circles have nothing left to do; sample data is never on the network.
  const showYourPart = !ended && !sample;
  const yourPart = showYourPart && <YourPart circle={circle} wallet={wallet} nowSecs={nowSecs} run={run} />;

  // Try circles: the ?try= link token (or the one this browser remembered)
  // words the guide and lets the helpers honour the skip choice.
  const isTry = !sample && isTryCircle(circle);
  const urlToken = useSearchParams().get("try");
  // The remembered token is read after the first render, so the server's HTML
  // and the browser's first render agree.
  const [storedToken, setStoredToken] = useState<string | null>(null);
  useEffect(() => {
    if (!isTry) return;
    const t = setTimeout(() => setStoredToken(loadTryToken(circle.id)), 0);
    return () => clearTimeout(t);
  }, [isTry, circle.id]);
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
          {showYourPart && (
            <div className="lg:hidden">
              <TelegramCard circleId={circle.id} />
            </div>
          )}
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
          {showYourPart && (
            <div className="hidden lg:block">
              <TelegramCard circleId={circle.id} />
            </div>
          )}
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

const Legend = memo(function Legend({ circle }: { circle: CircleView }) {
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
});

const Footer = memo(function Footer({ updatedAt, sample }: { updatedAt: number | null; sample: boolean }) {
  // Local time depends on the visitor's clock and time zone, so it is only
  // shown once the page runs in the browser (the server can't know it).
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  const time =
    updatedAt && inBrowser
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
});
