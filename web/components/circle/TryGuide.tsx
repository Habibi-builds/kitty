"use client";

import { useEffect, useRef } from "react";
import { Sparkle } from "lucide-react";
import type { CircleView } from "@/lib/kitty";
import { tryGuide } from "@/lib/try";

/**
 * A slim strip under the header of a try circle: one sentence for what's
 * happening now and what to do. Terracotta, because it is about the present.
 */
export function TryGuide({ circle, skip, you, nowSecs }: { circle: CircleView; skip: boolean; you: boolean; nowSecs: number }) {
  const text = tryGuide(circle, skip, you, nowSecs);
  if (!text) return null;
  return (
    <div className="mx-auto mt-6 flex max-w-[720px] justify-center">
      <p
        role="status"
        aria-live="polite"
        className="flex items-start gap-2 rounded-card border border-terracotta/25 bg-terracotta-tint px-4 py-2.5 text-[13px] leading-snug text-terracotta-ink sm:rounded-full"
      >
        <Sparkle className="mt-px size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span>{text}</span>
      </p>
    </div>
  );
}

/**
 * While a try circle's page is open and running, ask the server every few
 * seconds to let the helpers do whatever is due (join, pay, pay out). When the
 * server did something, re-read the circle at once; when more is due, ask again
 * straight away. Pauses while the tab is hidden.
 */
export function useTryTicks(circleId: number, token: string | null, active: boolean, refresh: () => void) {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const loop = async () => {
      if (stopped) return;
      let again = false;
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch(`/api/try/${circleId}/tick`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token }),
          });
          const body = (await res.json().catch(() => ({}))) as { did?: string | null; more?: boolean };
          if (body.did) refreshRef.current();
          again = !!body.more;
        } catch {
          /* offline for a moment: try again on the next beat */
        }
      }
      if (!stopped) timer = setTimeout(loop, again ? 300 : 5000);
    };
    timer = setTimeout(loop, 500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, circleId, token]);
}
