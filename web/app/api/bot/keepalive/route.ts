/**
 * GET /api/bot/keepalive: a daily Vercel Cron job (see vercel.json).
 *
 * Supabase pauses free projects after a week with too little activity, and
 * it doesn't say whether pg_cron jobs inside the database count. So once a
 * day, from outside the database, this makes a real request to Supabase's
 * API (a small write). It does not depend on pg_cron, so it also keeps the
 * project awake if the 30-second job ever stops.
 *
 * Vercel Cron sends "Authorization: Bearer <CRON_SECRET>"; anything else is refused.
 */
import { supabaseStore } from "@/lib/bot/store";
import { sameSecret } from "@/lib/server/same-secret";

export async function GET(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  if (!sameSecret(auth.replace(/^Bearer /, ""), process.env.CRON_SECRET)) {
    return new Response("Forbidden", { status: 403 });
  }
  try {
    await supabaseStore.keepAlive();
    return Response.json({ ok: true });
  } catch (e) {
    console.error("keepalive failed:", e instanceof Error ? e.message : "unknown error");
    return Response.json({ ok: false }, { status: 502 });
  }
}
