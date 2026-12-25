/**
 * POST /api/bot/tick: one round of the bot's work, called every 30 seconds
 * by Supabase (pg_cron + pg_net, see supabase/migrations).
 *
 * The caller must send the tick secret in the X-Kitty-Tick header. That
 * secret was generated inside the database and is read from there, so no
 * person ever has to copy it. Safe to call repeatedly: see lib/bot/engine.ts.
 */
import { runTick } from "@/lib/bot/engine";
import { settleAsBot } from "@/lib/bot/settle";
import { supabaseStore } from "@/lib/bot/store";
import { telegram } from "@/lib/bot/telegram";
import { readNamedCircles } from "@/lib/server/member-names";
import { sameSecret } from "@/lib/server/same-secret";

/** A tick may pay out a few rounds, each one a transaction of ~5–10 s. */
export const maxDuration = 60;

// The expected secret, remembered for a few minutes to save a database read per tick.
let cached: { value: string | null; at: number } | null = null;
async function expectedSecret(): Promise<string | null> {
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value;
  cached = { value: await supabaseStore.tickSecret(), at: Date.now() };
  return cached.value;
}

export async function POST(request: Request) {
  const given = request.headers.get("x-kitty-tick");
  let ok = false;
  try {
    ok = !!given && sameSecret(given, await expectedSecret());
  } catch {
    return Response.json({ error: "Store unavailable." }, { status: 503 });
  }
  if (!ok) return new Response("Forbidden", { status: 403 });

  try {
    const report = await runTick({
      store: supabaseStore,
      messenger: telegram,
      readCircles: readNamedCircles,
      settle: settleAsBot,
      now: () => Math.floor(Date.now() / 1000),
    });
    if (report.errors.length) console.error("bot tick:", report.errors.join(" | "));
    return Response.json(report);
  } catch (e) {
    console.error("bot tick failed:", e instanceof Error ? e.message : "unknown error");
    return Response.json({ error: "Tick failed." }, { status: 502 });
  }
}
