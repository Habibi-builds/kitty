/**
 * Kitty's database (Supabase), over its REST API (PostgREST) with the
 * service key. Server only: the key is read from SUPABASE_SERVICE_ROLE_KEY
 * and never logged or returned; errors carry only PostgREST's short code.
 */

export class SupabaseError extends Error {}

function supabaseEnv(): { base: string; key: string } {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new SupabaseError("Supabase is not configured");
  // Accept the project URL with or without a trailing /rest/v1/.
  const base = url.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  return { base, key };
}

export async function rest<T>(
  path: string,
  init: { method?: string; body?: unknown; prefer?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const { base, key } = supabaseEnv();
  const res = await fetch(`${base}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.prefer ? { Prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: init.signal,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new SupabaseError(`${init.method ?? "GET"} ${path.split("?")[0]}: ${res.status} ${err.code ?? ""} ${err.message ?? ""}`.trim());
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** PostgREST filters. */
export const eq = (v: string | number) => `eq.${encodeURIComponent(String(v))}`;
export const inList = (vs: (string | number)[]) =>
  `in.(${vs.map((v) => encodeURIComponent(`"${String(v).replace(/"/g, "")}"`)).join(",")})`;
