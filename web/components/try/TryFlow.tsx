"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, CircleAlert, LoaderCircle } from "lucide-react";
import { connect, useWallet } from "@/lib/wallet";
import { config } from "@/lib/config";
import { formatKusd, shortAddress } from "@/lib/format";
import { loadTryToken, saveTryToken, tryLink } from "@/lib/try-links";
import { button, Card, LiveBadge } from "@/components/ui";
import { TestMoney } from "@/components/WalletButton";

const NEED = BigInt(config.try.visitorNeedsKusd) * BigInt(10) ** BigInt(config.token.decimals);

type Phase = "idle" | "creating" | "joining";

/**
 * "Try a 3-minute circle": connect, have some test KUSD, make one choice,
 * and the server sets up a circle with two helpers. Then off to the circle page.
 */
export function TryFlow() {
  const wallet = useWallet();
  const router = useRouter();
  const [skip, setSkip] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<{ text: string; id?: number } | null>(null);

  const connected = wallet.status === "connected" && !!wallet.address;
  const account = wallet.account;
  const funded = !!account && account.kusd !== null && account.kusd >= NEED;
  const ready = connected && funded && skip !== null && phase === "idle";

  async function start() {
    if (!ready || !wallet.address) return;
    setError(null);
    setPhase("creating");
    try {
      const res = await fetch("/api/try", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: wallet.address, skip }),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: number; token?: string; error?: string };
      if (!res.ok || !body.id || !body.token) {
        setError({ text: body.error ?? "Couldn't set up your circle just now. Please try again in a minute.", id: body.id });
        setPhase("idle");
        return;
      }
      saveTryToken(body.id, body.token);

      // Helpers join one at a time, each in its own short request.
      setPhase("joining");
      for (let i = 0; i < 6; i++) {
        const t = await fetch(`/api/try/${body.id}/tick`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: body.token }),
        });
        const tb = (await t.json().catch(() => ({}))) as { more?: boolean };
        if (!tb.more) break;
      }
      router.push(tryLink(body.id, body.token));
    } catch {
      setError({ text: "Couldn't reach Kitty just now. Check your connection and try again." });
      setPhase("idle");
    }
  }

  return (
    <div className="mx-auto max-w-[620px]">
      <header className="flex flex-col items-center text-center">
        <LiveBadge>Test money only</LiveBadge>
        <h1 className="mt-4 text-[40px] leading-[1.05] font-medium tracking-[var(--tracking-display)] text-espresso sm:text-[52px]">
          Try a 3-minute circle
        </h1>
        <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-muted">
          You&rsquo;re Member 1, so the first pot is yours. Helper A and Helper B are run by Kitty and pay on their own.
          You pay your share of 100 test KUSD each round, and watch where every coin goes.
        </p>
      </header>

      <Card aria-label="Set up your circle" className="mt-10 p-5 sm:p-8">
        <ol className="flex flex-col">
          <Step n={1} done={connected} title="Connect your wallet">
            {connected ? (
              <p>
                Connected as <span className="font-mono text-[12px] text-espresso">{shortAddress(wallet.address!)}</span>.
              </p>
            ) : (
              <>
                <p>Use Varial, xBull, Albedo, Lobstr or another Stellar wallet, set to Testnet.</p>
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => void connect()}
                    disabled={wallet.status === "connecting"}
                    className={button.primary}
                  >
                    {wallet.status === "connecting" ? "Connecting…" : "Connect wallet"}
                  </button>
                </div>
              </>
            )}
          </Step>

          <Step n={2} done={funded} title={`Have ${config.try.visitorNeedsKusd} test KUSD`} muted={!connected}>
            {!connected ? (
              <p>Your deposit and your first payment, before your pot arrives.</p>
            ) : !account ? (
              <p>Checking your balance…</p>
            ) : funded ? (
              <p>You have {formatKusd(account.kusd!)}. That&rsquo;s enough.</p>
            ) : (
              <>
                <p>
                  {account.kusd === null || !account.exists
                    ? "Your wallet can't hold KUSD yet. Get test money sets it up and sends 1,000 KUSD."
                    : `You have ${formatKusd(account.kusd)}. Get test money sends 1,000 KUSD more.`}
                </p>
                <div className="mt-3">
                  <TestMoney address={wallet.address!} account={account} compact />
                </div>
              </>
            )}
          </Step>

          <Step n={3} done={skip !== null} title="Should a helper skip a payment?" muted={!funded} last>
            <fieldset disabled={!funded || phase !== "idle"} className="mt-1 grid gap-2.5">
              <legend className="sr-only">Should a helper skip a payment?</legend>
              <Choice
                checked={skip === false}
                onChange={() => setSkip(false)}
                title="No, everyone pays"
                text="Three rounds, three pots. The simplest way to see a circle work."
              />
              <Choice
                checked={skip === true}
                onChange={() => setSkip(true)}
                title="Yes, Helper A takes their pot in round 2, then skips round 3"
                text="The real fear in a savings circle. Watch Helper A's deposit cover it so Helper B still gets the full pot."
              />
            </fieldset>
          </Step>
        </ol>

        <div className="mt-6 flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] leading-snug text-muted">
            Rounds last about a minute. You&rsquo;ll sign your own payments; Kitty never signs for you.
          </p>
          <button
            type="button"
            onClick={() => void start()}
            disabled={!ready}
            aria-busy={phase !== "idle"}
            className={`${button.primary} shrink-0 ${phase !== "idle" ? "disabled:cursor-progress disabled:bg-cocoa disabled:text-white" : ""}`}
          >
            {phase !== "idle" && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
            {phase === "creating" ? "Creating your circle…" : phase === "joining" ? "Helpers are joining…" : "Create my circle"}
            {phase === "idle" && <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />}
          </button>
        </div>

        <div role="status" aria-live="polite" className="empty:hidden">
          {error && (
            <p className="mt-4 flex flex-wrap items-start gap-x-2 gap-y-1 text-[13px] leading-snug text-missed-ink">
              <CircleAlert className="mt-px size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              <span>{error.text}</span>
              {error.id && (
                <Link
                  href={tryLink(error.id, loadTryToken(error.id))}
                  className="text-espresso underline decoration-line-strong underline-offset-2 hover:decoration-espresso"
                >
                  Open your circle
                </Link>
              )}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}

function Step({
  n,
  done,
  title,
  muted = false,
  last = false,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  muted?: boolean;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={`flex gap-4 ${last ? "" : "border-b border-line pb-5 mb-5"}`}>
      <span
        aria-hidden="true"
        className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium tabular ${
          done ? "border-paid/40 bg-paid-tint text-paid-ink" : muted ? "border-line bg-surface text-muted" : "border-line-strong bg-card text-espresso"
        }`}
      >
        {done ? <Check className="size-3.5" strokeWidth={2.2} /> : n}
      </span>
      <div className={`min-w-0 flex-1 text-[13px] leading-relaxed ${muted ? "text-muted/80" : "text-muted"}`}>
        <h2 className={`text-[14px] font-medium ${muted ? "text-muted" : "text-espresso"}`}>
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </h2>
        <div className="mt-1">{children}</div>
      </div>
    </li>
  );
}

function Choice({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-card border p-4 transition-colors duration-200 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-terracotta ${
        checked ? "border-cocoa/50 bg-surface" : "border-line bg-card hover:border-line-strong"
      }`}
    >
      <input type="radio" name="skip" checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] ${
          checked ? "border-cocoa" : "border-line-strong"
        }`}
      >
        {checked && <span className="size-2 rounded-full bg-cocoa" />}
      </span>
      <span>
        <span className="block text-[13px] font-medium text-espresso">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-muted">{text}</span>
      </span>
    </label>
  );
}
