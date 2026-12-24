/**
 * What the bot remembers, behind a small interface so the engine can be
 * tested with an in-memory store (see bot.test.ts).
 *
 * The real store is Supabase, reached over its REST API (PostgREST) with the
 * service key. Server only: the key is read from SUPABASE_SERVICE_ROLE_KEY
 * and never logged or returned.
 */
import type { CircleView } from "@/lib/kitty";
import { fromJson, toJson } from "@/lib/circle-json";
import type { Channel, ChatRef } from "./messenger";

export type ChatKind = "private" | "group";

export interface FollowRow {
  chat: ChatRef;
  kind: ChatKind;
  circleId: number;
}

export interface MessageRecord {
  key: string;
  state: "sending" | "sent";
  messageId: string | null;
  textHash: string | null;
}

export interface Store {
  /** A lease so two ticks never overlap. True if this caller got it. */
  tryLock(name: string, secs: number): Promise<boolean>;
  unlock(name: string): Promise<void>;

  upsertChat(chat: ChatRef, kind: ChatKind): Promise<void>;
  setChatActive(chat: ChatRef, active: boolean): Promise<void>;
  moveChat(chat: ChatRef, newId: string): Promise<void>;

  follow(chat: ChatRef, circleId: number): Promise<void>;
  /** Stop following one circle, or all (null). Returns how many follows were removed. */
  unfollow(chat: ChatRef, circleId: number | null): Promise<number>;
  chatFollows(chat: ChatRef): Promise<number[]>;
  /** Every follow in an active chat. */
  allFollows(): Promise<FollowRow[]>;

  circleStates(ids: number[]): Promise<Map<number, CircleView>>;
  saveCircleState(c: CircleView): Promise<void>;

  getMessages(chat: ChatRef, keys: string[]): Promise<Map<string, MessageRecord>>;
  /** Take a message key before sending. False if it was already taken (sent or being sent). */
  claimMessage(chat: ChatRef, key: string): Promise<boolean>;
  recordSent(chat: ChatRef, key: string, messageId: string, textHash: string | null): Promise<void>;
  /** Give a key back after a failed send, so a later tick can try again. */
  releaseMessage(chat: ChatRef, key: string): Promise<void>;

  setWallet(channel: Channel, userId: string, address: string | null): Promise<void>;
  getWallet(channel: Channel, userId: string): Promise<string | null>;
  /** People who linked one of these addresses and have a private chat with the bot. */
  walletLinks(channel: Channel, addresses: string[]): Promise<{ userId: string; address: string }[]>;

  /** True the first time an update id is seen. */
  firstSeen(updateId: number): Promise<boolean>;
  tickSecret(): Promise<string | null>;
  keepAlive(): Promise<void>;
}

/* ---------- Supabase ---------- */

class SupabaseError extends Error {}

function supabaseEnv(): { base: string; key: string } {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new SupabaseError("Supabase is not configured");
  // Accept the project URL with or without a trailing /rest/v1/.
  const base = url.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  return { base, key };
}

async function rest<T>(
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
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
  });
  if (!res.ok) {
    // PostgREST errors carry no secrets; keep only the short code and message.
    const err = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new SupabaseError(`${init.method ?? "GET"} ${path.split("?")[0]}: ${res.status} ${err.code ?? ""} ${err.message ?? ""}`.trim());
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

const eq = (v: string | number) => `eq.${encodeURIComponent(String(v))}`;
const inList = (vs: (string | number)[]) => `in.(${vs.map((v) => encodeURIComponent(`"${String(v).replace(/"/g, "")}"`)).join(",")})`;
const chatFilter = (chat: ChatRef) => `channel=${eq(chat.channel)}&chat_id=${eq(chat.id)}`;

export const supabaseStore: Store = {
  async tryLock(name, secs) {
    return rest<boolean>("rpc/bot_try_lock", { method: "POST", body: { p_name: name, p_secs: secs } });
  },
  async unlock(name) {
    await rest("rpc/bot_unlock", { method: "POST", body: { p_name: name } });
  },

  async upsertChat(chat, kind) {
    await rest("bot_chats?on_conflict=channel,chat_id", {
      method: "POST",
      body: { channel: chat.channel, chat_id: chat.id, kind, active: true },
      prefer: "resolution=merge-duplicates",
    });
  },
  async setChatActive(chat, active) {
    await rest(`bot_chats?${chatFilter(chat)}`, { method: "PATCH", body: { active } });
  },
  async moveChat(chat, newId) {
    await rest("rpc/bot_move_chat", { method: "POST", body: { p_channel: chat.channel, p_old: chat.id, p_new: newId } });
  },

  async follow(chat, circleId) {
    await rest("bot_follows?on_conflict=channel,chat_id,circle_id", {
      method: "POST",
      body: { channel: chat.channel, chat_id: chat.id, circle_id: circleId },
      prefer: "resolution=ignore-duplicates",
    });
  },
  async unfollow(chat, circleId) {
    const rows = await rest<unknown[]>(
      `bot_follows?${chatFilter(chat)}${circleId === null ? "" : `&circle_id=${eq(circleId)}`}`,
      { method: "DELETE", prefer: "return=representation" },
    );
    return rows.length;
  },
  async chatFollows(chat) {
    const rows = await rest<{ circle_id: number }[]>(`bot_follows?select=circle_id&${chatFilter(chat)}&order=circle_id`);
    return rows.map((r) => r.circle_id);
  },
  async allFollows() {
    const rows = await rest<{ channel: Channel; chat_id: string; circle_id: number; bot_chats: { kind: ChatKind } }[]>(
      "bot_follows?select=channel,chat_id,circle_id,bot_chats!inner(kind,active)&bot_chats.active=is.true",
    );
    return rows.map((r) => ({ chat: { channel: r.channel, id: r.chat_id }, kind: r.bot_chats.kind, circleId: r.circle_id }));
  },

  async circleStates(ids) {
    const out = new Map<number, CircleView>();
    if (!ids.length) return out;
    const rows = await rest<{ circle_id: number; state: string }[]>(`bot_circles?select=circle_id,state&circle_id=${inList(ids)}`);
    for (const r of rows) out.set(r.circle_id, fromJson<CircleView>(typeof r.state === "string" ? r.state : JSON.stringify(r.state)));
    return out;
  },
  async saveCircleState(c) {
    await rest("bot_circles?on_conflict=circle_id", {
      method: "POST",
      body: { circle_id: c.id, state: JSON.parse(toJson(c)), ledger: c.ledger, updated_at: new Date().toISOString() },
      prefer: "resolution=merge-duplicates",
    });
  },

  async getMessages(chat, keys) {
    const out = new Map<string, MessageRecord>();
    if (!keys.length) return out;
    const rows = await rest<{ key: string; state: "sending" | "sent"; message_id: string | null; text_hash: string | null }[]>(
      `bot_messages?select=key,state,message_id,text_hash&${chatFilter(chat)}&key=${inList(keys)}`,
    );
    for (const r of rows) out.set(r.key, { key: r.key, state: r.state, messageId: r.message_id, textHash: r.text_hash });
    return out;
  },
  async claimMessage(chat, key) {
    const rows = await rest<unknown[]>("bot_messages?on_conflict=channel,chat_id,key", {
      method: "POST",
      body: { channel: chat.channel, chat_id: chat.id, key, state: "sending" },
      prefer: "resolution=ignore-duplicates,return=representation",
    });
    return rows.length === 1;
  },
  async recordSent(chat, key, messageId, textHash) {
    await rest(`bot_messages?${chatFilter(chat)}&key=${eq(key)}`, {
      method: "PATCH",
      body: { state: "sent", message_id: messageId, text_hash: textHash, updated_at: new Date().toISOString() },
    });
  },
  async releaseMessage(chat, key) {
    await rest(`bot_messages?${chatFilter(chat)}&key=${eq(key)}`, { method: "DELETE" });
  },

  async setWallet(channel, userId, address) {
    if (address === null) {
      await rest(`bot_wallets?channel=${eq(channel)}&user_id=${eq(userId)}`, { method: "DELETE" });
      return;
    }
    await rest("bot_wallets?on_conflict=channel,user_id", {
      method: "POST",
      body: { channel, user_id: userId, address, updated_at: new Date().toISOString() },
      prefer: "resolution=merge-duplicates",
    });
  },
  async getWallet(channel, userId) {
    const rows = await rest<{ address: string }[]>(`bot_wallets?select=address&channel=${eq(channel)}&user_id=${eq(userId)}`);
    return rows[0]?.address ?? null;
  },
  async walletLinks(channel, addresses) {
    if (!addresses.length) return [];
    const links = await rest<{ user_id: string; address: string }[]>(
      `bot_wallets?select=user_id,address&channel=${eq(channel)}&address=${inList(addresses)}`,
    );
    if (!links.length) return [];
    // Only people with an open private chat (in Telegram, its id is the user id).
    const chats = await rest<{ chat_id: string }[]>(
      `bot_chats?select=chat_id&channel=${eq(channel)}&kind=eq.private&active=is.true&chat_id=${inList(links.map((l) => l.user_id))}`,
    );
    const open = new Set(chats.map((c) => c.chat_id));
    return links.filter((l) => open.has(l.user_id)).map((l) => ({ userId: l.user_id, address: l.address }));
  },

  async firstSeen(updateId) {
    const rows = await rest<unknown[]>("bot_updates?on_conflict=update_id", {
      method: "POST",
      body: { update_id: updateId },
      prefer: "resolution=ignore-duplicates,return=representation",
    });
    return rows.length === 1;
  },
  async tickSecret() {
    const rows = await rest<{ value: string }[]>("bot_settings?select=value&name=eq.tick_secret");
    return rows[0]?.value ?? null;
  },
  async keepAlive() {
    await rest("rpc/bot_keepalive", { method: "POST", body: {} });
  },
};
