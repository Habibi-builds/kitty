"use client";
/**
 * The last state of each circle this browser saw, so a revisit shows it at
 * once while a fresh read runs in the background.
 *
 * Circle data is public (it's on the public record), so localStorage is fine.
 * Amounts are bigints, which JSON can't hold: they're stored as {"$n": "123"}.
 * Storage may be blocked or full; every call is wrapped and failure is silent.
 */
import type { CircleView } from "./kitty";

const PREFIX = "kitty.circle.v1.";
const KEEP = 12; // circles remembered per browser

interface Entry {
  at: number; // Date.now() of the read
  circle: CircleView;
}

const encode = (v: Entry) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? { $n: x.toString() } : x));
const decode = (s: string) =>
  JSON.parse(s, (_k, x) => (x && typeof x === "object" && typeof x.$n === "string" ? BigInt(x.$n) : x)) as Entry;

export function loadCachedCircle(id: number): Entry | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + id);
    if (!raw) return null;
    const e = decode(raw);
    return e?.circle?.id === id && Array.isArray(e.circle.members) ? e : null;
  } catch {
    return null;
  }
}

let memo: { raw: string | null; entry: Entry | null } = { raw: null, entry: null };

/**
 * The same as loadCachedCircle, but returns the very same object while the
 * stored copy hasn't changed (what React's useSyncExternalStore needs).
 */
export function loadCachedCircleStable(id: number): Entry | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PREFIX + id);
  } catch {
    /* storage blocked */
  }
  if (raw !== memo.raw) memo = { raw, entry: raw ? loadCachedCircle(id) : null };
  return memo.entry;
}

export function saveCachedCircle(circle: CircleView, at: number) {
  try {
    window.localStorage.setItem(PREFIX + circle.id, encode({ at, circle }));
    // Keep only the most recent few.
    const keys: { key: string; at: number }[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const at = Number(/"at":(\d+)/.exec(window.localStorage.getItem(key) ?? "")?.[1] ?? 0);
      keys.push({ key, at });
    }
    keys.sort((a, b) => b.at - a.at);
    for (const k of keys.slice(KEEP)) window.localStorage.removeItem(k.key);
  } catch {
    /* storage blocked or full: no cache this time */
  }
}
