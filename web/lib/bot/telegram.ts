/**
 * The Telegram side of the bot: the Bot API over HTTPS.
 *
 * Server only. The bot token is read from TELEGRAM_BOT_TOKEN and is never
 * logged or returned: error messages from here never include the URL.
 */
import { MessengerError, type ChatRef, type Messenger, type OutMessage, type SendFailure } from "./messenger";

const API = "https://api.telegram.org";

function token(): string {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  return t;
}

interface TgResponse<T> {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}

/** Call one Bot API method. Throws MessengerError, never with the token in it. */
export async function callTelegram<T>(method: string, body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/bot${token()}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new MessengerError({ kind: "other", detail: `${method}: network error` });
  }
  const json = (await res.json().catch(() => ({ ok: false, description: "bad response" }))) as TgResponse<T>;
  if (json.ok) return json.result as T;
  throw new MessengerError(failureOf(json, method));
}

function failureOf(r: TgResponse<unknown>, method: string): SendFailure {
  const d = (r.description ?? "").toLowerCase();
  if (r.parameters?.migrate_to_chat_id) return { kind: "moved", newId: String(r.parameters.migrate_to_chat_id) };
  if (r.error_code === 429) return { kind: "slow-down" };
  if (r.error_code === 403 || d.includes("chat not found") || d.includes("bot was kicked") || d.includes("not a member")) {
    return { kind: "gone" };
  }
  if (d.includes("message to edit not found") || d.includes("message to delete not found")) return { kind: "missing" };
  return { kind: "other", detail: `${method}: ${r.error_code ?? "?"} ${r.description ?? ""}`.trim() };
}

/* ---------- formatting ---------- */

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** **bold** → <b>bold</b>, everything else escaped (Telegram's HTML mode). */
export function toTelegramHtml(text: string): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/gs, "<b>$1</b>");
}

function payload(message: OutMessage) {
  return {
    text: toTelegramHtml(message.text),
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(message.buttons?.length
      ? { reply_markup: { inline_keyboard: [message.buttons.map((b) => ({ text: b.label, url: b.url }))] } }
      : {}),
  };
}

/* ---------- the Messenger ---------- */

export const telegram: Messenger = {
  channel: "telegram",

  async send(chat: ChatRef, message: OutMessage): Promise<string> {
    const sent = await callTelegram<{ message_id: number }>("sendMessage", { chat_id: chat.id, ...payload(message) });
    return String(sent.message_id);
  },

  async edit(chat: ChatRef, messageId: string, message: OutMessage): Promise<void> {
    try {
      await callTelegram("editMessageText", { chat_id: chat.id, message_id: Number(messageId), ...payload(message) });
    } catch (e) {
      // Telegram refuses an edit that changes nothing; for us that's success.
      if (e instanceof MessengerError && e.failure.kind === "other" && /not modified/i.test(e.failure.detail)) return;
      throw e;
    }
  },

  async remove(chat: ChatRef, messageId: string): Promise<boolean> {
    try {
      await callTelegram("deleteMessage", { chat_id: chat.id, message_id: Number(messageId) });
      return true;
    } catch {
      return false;
    }
  },
};

/* ---------- incoming updates ---------- */

/** The parts of a Telegram update the bot uses. Everything else is ignored. */
export interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; is_bot?: boolean };
    chat: { id: number; type: "private" | "group" | "supergroup" | "channel" };
    text?: string;
    migrate_to_chat_id?: number;
  };
  my_chat_member?: {
    chat: { id: number; type: "private" | "group" | "supergroup" | "channel" };
    new_chat_member: { status: string };
  };
}
