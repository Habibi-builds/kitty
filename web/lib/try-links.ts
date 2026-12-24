"use client";
/**
 * Remembers each try circle's ?try= token in this browser, so the guide and
 * the helpers' skip choice survive opening the circle without the full link.
 * Storage may be blocked; every call is wrapped.
 */
const KEY = "kitty.try.tokens.v1";

function readAll(): Record<string, string> {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveTryToken(id: number, token: string) {
  try {
    const all = readAll();
    all[String(id)] = token;
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: the link itself still carries the token */
  }
}

export function loadTryToken(id: number): string | null {
  const t = readAll()[String(id)];
  return typeof t === "string" && /^[01]\.[A-Za-z0-9_-]{22}$/.test(t) ? t : null;
}

export const tryLink = (id: number, token: string | null) => `/circle/${id}${token ? `?try=${encodeURIComponent(token)}` : ""}`;
