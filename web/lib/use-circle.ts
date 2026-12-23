"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { config } from "./config";
import { CircleReadError, readCircle, type CircleView } from "./kitty";

export interface CircleState {
  data: CircleView | null;
  error: CircleReadError | null;
  loading: boolean;
  /** Date.now() of the last successful read. */
  updatedAt: number | null;
  refresh: () => void;
}

/**
 * Reads a circle and re-reads it every 10 seconds while the tab is visible.
 * A failed poll keeps the last good data on screen and reports the error.
 */
export function useCircle(id: number | null): CircleState {
  const [data, setData] = useState<CircleView | null>(null);
  const [error, setError] = useState<CircleReadError | null>(null);
  const [loading, setLoading] = useState(id !== null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (id === null || inFlight.current) return;
    inFlight.current = true;
    try {
      const c = await readCircle(id);
      setData(c);
      setError(null);
      setUpdatedAt(Date.now());
    } catch (e) {
      setError(
        e instanceof CircleReadError ? e : new CircleReadError("network", String(e)),
      );
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id === null) return;
    // First read right away (from a timer callback, like every later poll).
    const first = setTimeout(() => void load(), 0);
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
      clearTimeout(first);
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [id, load]);

  return { data, error, loading, updatedAt, refresh: load };
}

/** Current Unix time in seconds, ticking once a second while `active`. */
export function useNowSecs(active: boolean): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}
