"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { config } from "./config";
import { CircleReadError, type CircleView } from "./kitty";
import { loadCachedCircle, saveCachedCircle } from "./circle-cache";
import { fromJson } from "./circle-json";

export interface CircleState {
  data: CircleView | null;
  error: CircleReadError | null;
  loading: boolean;
  /** Date.now() of the last successful read. */
  updatedAt: number | null;
  /** Re-read now. If a read is already running, another follows it. */
  refresh: () => void;
  /** Show a state we already know is current (e.g. from a confirmed transaction). */
  apply: (circle: CircleView) => void;
}

/** A circle read on the server for this page, with when it was read. */
export interface InitialCircle {
  circle: CircleView;
  at: number;
}

/**
 * One fresh read, through Kitty's own /api/circle/:id (which reads the
 * circle's storage entry on Stellar). Going through the server keeps the
 * Stellar SDK out of the browser until someone actually acts.
 */
async function fetchCircle(id: number): Promise<{ circle: CircleView; at: number }> {
  let res: Response;
  try {
    res = await fetch(`/api/circle/${id}`, { cache: "no-store" });
  } catch (e) {
    throw new CircleReadError("network", String(e));
  }
  if (res.status === 404) throw new CircleReadError("not-found", `Circle ${id} does not exist`);
  if (!res.ok) throw new CircleReadError("network", `HTTP ${res.status}`);
  return fromJson<{ circle: CircleView; at: number }>(await res.text());
}

/**
 * Reads a circle and re-reads it every 10 seconds while the tab is visible.
 *
 * - Starts from the server's read when there is one; otherwise from this
 *   browser's last known copy (shown at once), then reads fresh.
 * - A read that comes back older than what's on screen is ignored, so a slow
 *   poll can't undo a just-confirmed payment.
 * - A failed poll keeps the last good data on screen and reports the error.
 */
export function useCircle(id: number | null, initial: InitialCircle | null = null): CircleState {
  const [data, setData] = useState<CircleView | null>(initial?.circle ?? null);
  const [error, setError] = useState<CircleReadError | null>(null);
  const [loading, setLoading] = useState(id !== null && !initial);
  const [updatedAt, setUpdatedAt] = useState<number | null>(initial?.at ?? null);
  const current = useRef<CircleView | null>(initial?.circle ?? null);
  const inFlight = useRef(false);
  const again = useRef(false);

  const show = useCallback((next: CircleView, at: number) => {
    const shown = current.current;
    // Same circle, older ledger: a stale read. Keep what's on screen.
    if (shown && shown.id === next.id && next.ledger && shown.ledger && next.ledger < shown.ledger) return false;
    // Names never change: a state read from a transaction (which has none) keeps them.
    const c = !next.names && shown?.id === next.id && shown.names ? { ...next, names: shown.names } : next;
    current.current = c;
    setData(c);
    setError(null);
    setUpdatedAt(at);
    saveCachedCircle(c, at);
    return true;
  }, []);

  const load = useCallback(async () => {
    if (id === null) return;
    if (inFlight.current) {
      again.current = true; // read once more when this one finishes
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        try {
          const { circle, at } = await fetchCircle(id);
          show(circle, at);
        } catch (e) {
          setError(e instanceof CircleReadError ? e : new CircleReadError("network", String(e)));
        }
      } while (again.current);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [id, show]);

  const apply = useCallback(
    (c: CircleView) => {
      if (c.id === id) show(c, Date.now());
    },
    [id, show],
  );

  useEffect(() => {
    if (id === null) return;
    // No server read: show this browser's last copy straight away (from a
    // timer callback, so it isn't a render-time read of storage).
    // With a server read: remember it for next time.
    const cached = setTimeout(() => {
      if (initial && current.current === initial.circle) saveCachedCircle(initial.circle, initial.at);
      if (current.current) return;
      const c = loadCachedCircle(id);
      if (c) {
        current.current = c.circle;
        setData(c.circle);
        setUpdatedAt(c.at);
        setLoading(false);
      }
    }, 0);
    // Fresh data from the server needs no immediate re-read; anything else does.
    const first = setTimeout(() => void load(), initial ? config.pollMs : 0);
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (!timer) timer = setInterval(() => void load(), config.pollMs);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else {
        void load();
        start();
      }
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(cached);
      clearTimeout(first);
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // `initial` only decides the first read's timing; it must not restart polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, load]);

  return { data, error, loading, updatedAt, refresh: load, apply };
}

/**
 * The server's clock when it rendered the page (Unix seconds), so the first
 * client render shows the same countdowns as the server's HTML. Null when the
 * page wasn't rendered with a server read.
 */
export const RenderClock = createContext<number | null>(null);

/** Current Unix time in seconds, ticking once a second while `active`. */
export function useNowSecs(active: boolean): number {
  const rendered = useContext(RenderClock);
  const [now, setNow] = useState(() => rendered ?? Math.floor(Date.now() / 1000));
  useEffect(() => {
    // Catch up from the server's clock right after the first render.
    const sync = setTimeout(() => setNow(Math.floor(Date.now() / 1000)), 0);
    if (!active) return () => clearTimeout(sync);
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => {
      clearTimeout(sync);
      clearInterval(t);
    };
  }, [active]);
  return now;
}
