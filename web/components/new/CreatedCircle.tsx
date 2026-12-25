"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, CircleAlert, Copy, LoaderCircle, Send } from "lucide-react";
import { config } from "@/lib/config";
import { txUrl } from "@/lib/format";
import { inviteMessage, type RoundKind } from "@/lib/new-circle";
import { button, Card, LiveBadge } from "@/components/ui";

export interface Created {
  circleId: number;
  hash: string;
  members: number;
  /** "100 KUSD" */
  amount: string;
  round: RoundKind;
  /** What happened to the member names. */
  names: "none" | "saving" | "saved" | { failed: string; retry: boolean };
  code: string | null;
}

/** Shown after the circle is created: share it, and open it. */
export function CreatedCircle({ created, onRetryNames }: { created: Created; onRetryNames: (c: Created) => void }) {
  const url = `${config.siteUrl}/circle/${created.circleId}`;
  const invite = inviteMessage({ circleId: created.circleId, members: created.members, amount: created.amount, round: created.round });
  const groupLink = `https://t.me/${config.bot.telegramUsername}?startgroup=circle_${created.circleId}`;
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    if (!created.code) return;
    setRetrying(true);
    try {
      const res = await fetch("/api/names/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ circleId: created.circleId, txHash: created.hash, code: created.code }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; retry?: boolean };
      onRetryNames({ ...created, names: res.ok ? "saved" : { failed: body.error ?? "The names couldn't be saved.", retry: !!body.retry } });
    } catch {
      onRetryNames({ ...created, names: { failed: "Couldn't reach Kitty. Check your connection and try again.", retry: true } });
    } finally {
      setRetrying(false);
    }
  }

  return (
    <div className="mx-auto max-w-[560px]">
      <header className="flex flex-col items-center text-center">
        <LiveBadge>Live on Stellar testnet</LiveBadge>
        <h1 className="mt-4 text-[40px] leading-[1.05] font-medium tracking-[var(--tracking-display)] text-espresso sm:text-[52px]">
          Circle #{created.circleId} is ready
        </h1>
        <p className="mt-4 max-w-[44ch] text-[15px] leading-relaxed text-muted">
          Now invite the members. It starts when all {created.members} have joined by paying their {created.amount} deposit.
        </p>
      </header>

      <Card aria-label="Share your circle" className="mt-10 flex flex-col gap-5 p-5 sm:p-6">
        <div>
          <p className="text-[14px] font-medium tracking-[-0.01em] text-espresso">Your circle&rsquo;s link</p>
          <div className="mt-2 flex items-center gap-2">
            <p className="tabular min-w-0 flex-1 truncate rounded-full border border-line bg-surface px-4 py-3 text-[13px] text-espresso">
              {url.replace(/^https:\/\//, "")}
            </p>
            <CopyButton text={url} label="Copy" copiedLabel="Copied" />
          </div>
        </div>

        <div className="border-t border-line pt-4">
          <p className="text-[14px] font-medium tracking-[-0.01em] text-espresso">Invite message</p>
          <p className="mt-2 rounded-card border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed whitespace-pre-line text-muted">
            {invite}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={invite} label="Copy invite message" copiedLabel="Copied. Paste it in your chat" />
            <a href={groupLink} target="_blank" rel="noreferrer" className={button.secondary}>
              <Send className="size-4" strokeWidth={1.6} aria-hidden="true" />
              Add Kitty to your group
            </a>
          </div>
          <p className="mt-2 text-[12px] leading-snug text-muted">
            In Telegram, Kitty posts each round&rsquo;s progress, reminders and payouts to the group.
          </p>
        </div>

        {created.names !== "none" && (
          <div className="border-t border-line pt-4 text-[13px] leading-snug" role="status" aria-live="polite">
            {created.names === "saving" && (
              <p className="flex items-center gap-2 text-muted">
                <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />
                Saving the names…
              </p>
            )}
            {created.names === "saved" && (
              <p className="flex items-center gap-2 text-paid-ink">
                <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                Names saved. Everyone sees them on the circle and in Telegram.
              </p>
            )}
            {typeof created.names === "object" && (
              <div>
                <p className="flex items-start gap-2 text-missed-ink">
                  <CircleAlert className="mt-px size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <span>
                    {created.names.failed}{" "}
                    {created.names.retry
                      ? "You can try again for 10 minutes. After that, members show as “Member 1”, “Member 2” and so on."
                      : "Members show as “Member 1”, “Member 2” and so on. The circle itself is fine."}
                  </span>
                </p>
                {created.names.retry && (
                  <button type="button" onClick={() => void retry()} disabled={retrying} className={`${button.secondary} mt-3`}>
                    {retrying && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
                    {retrying ? "Saving…" : "Try again"}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <a href={txUrl(created.hash)} target="_blank" rel="noreferrer" className="text-[12px] text-muted underline-offset-2 hover:text-espresso hover:underline">
            See it on Stellar
          </a>
          <Link href={`/circle/${created.circleId}`} className={button.primary}>
            Open your circle
            <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
          </Link>
        </div>
      </Card>
    </div>
  );
}

function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers: a hidden textarea.
      const t = document.createElement("textarea");
      t.value = text;
      t.setAttribute("readonly", "");
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.append(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }
  return (
    <button type="button" onClick={() => void copy()} className={`${button.secondary} shrink-0`} aria-live="polite">
      {copied ? <Check className="size-4 text-paid" strokeWidth={2} aria-hidden="true" /> : <Copy className="size-4" strokeWidth={1.6} aria-hidden="true" />}
      {copied ? copiedLabel : label}
    </button>
  );
}
