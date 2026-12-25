/**
 * POST /api/telegram: Telegram's webhook for @usekittybot.
 *
 * Telegram sends each update with the secret we gave it in setWebhook
 * (header X-Telegram-Bot-Api-Secret-Token). Anything without the right
 * secret is refused before it is read.
 */
import { handleUpdate } from "@/lib/bot/commands";
import { supabaseStore } from "@/lib/bot/store";
import { telegram, type TgUpdate } from "@/lib/bot/telegram";
import { readNamedCircle } from "@/lib/server/member-names";
import { sameSecret } from "@/lib/server/same-secret";

export const maxDuration = 30;

export async function POST(request: Request) {
  if (!sameSecret(request.headers.get("x-telegram-bot-api-secret-token"), process.env.TELEGRAM_WEBHOOK_SECRET)) {
    return new Response("Forbidden", { status: 403 });
  }
  let update: TgUpdate;
  try {
    update = (await request.json()) as TgUpdate;
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (typeof update?.update_id !== "number") return new Response("Bad request", { status: 400 });

  try {
    await handleUpdate(update, {
      store: supabaseStore,
      messenger: telegram,
      readCircle: readNamedCircle,
      now: () => Math.floor(Date.now() / 1000),
    });
  } catch (e) {
    // Never log the update itself (it may hold someone's message).
    console.error("telegram update failed:", e instanceof Error ? e.message : "unknown error");
  }
  // Always 200: Telegram would otherwise resend the same update again and again.
  return new Response("ok");
}
