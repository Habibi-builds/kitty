/**
 * Handling one incoming Telegram update: commands, and the bot being added to
 * or removed from a chat.
 *
 * Privacy: Telegram's privacy mode stays on, so in groups the bot only
 * receives commands meant for it. Even so, anything in a group that isn't a
 * command is ignored here without being read. No message text is stored;
 * only what a command needs (a circle number, a public wallet address).
 */
import { StrKey } from "@stellar/stellar-sdk";
import type { CircleView } from "@/lib/kitty";
import { CircleReadError } from "@/lib/kitty";
import { config } from "@/lib/config";
import type { ChatRef, Messenger, OutMessage } from "./messenger";
import type { ChatKind, Store } from "./store";
import type { TgUpdate } from "./telegram";
import { containsSecretKey } from "./secrets";
import { showStatus } from "./engine";
import { HELP, SECRET_WARNING, payoutInfoMessage } from "./words";

export interface CommandDeps {
  store: Store;
  messenger: Messenger;
  readCircle: (id: number) => Promise<CircleView>;
  now: () => number;
}

const reply = (text: string): OutMessage => ({ text });

const WELCOME = reply(
  "Hi, I'm Kitty. I keep this chat up to date on a savings circle: whose turn it is, who has paid, reminders and payouts.\n\nSend /link and the circle's number, e.g. /link 24. /help shows everything I can do.",
);

/** "/link@usekittybot 24" → { cmd: "link", args: ["24"] }; null if it's for another bot. */
export function parseCommand(text: string): { cmd: string; args: string[] } | null {
  const [head, ...args] = text.trim().split(/\s+/);
  const m = /^\/([a-z_]+)(?:@([A-Za-z0-9_]+))?$/i.exec(head);
  if (!m) return null;
  if (m[2] && m[2].toLowerCase() !== config.bot.telegramUsername.toLowerCase()) return null;
  return { cmd: m[1].toLowerCase(), args };
}

/** A circle number as people type it: "24" or "#24". */
function circleNumber(raw: string | undefined): number | null {
  const s = (raw ?? "").replace(/^#/, "");
  if (!/^\d{1,9}$/.test(s)) return null;
  const n = Number(s);
  return n <= 0xffffffff ? n : null;
}

export async function handleUpdate(update: TgUpdate, deps: CommandDeps): Promise<void> {
  const { store, messenger } = deps;
  if (!(await store.firstSeen(update.update_id))) return; // a retry of something already handled

  // Added to or removed from a chat.
  const member = update.my_chat_member;
  if (member) {
    const chat: ChatRef = { channel: "telegram", id: String(member.chat.id) };
    const kind: ChatKind = member.chat.type === "private" ? "private" : "group";
    const status = member.new_chat_member.status;
    if (status === "left" || status === "kicked") {
      await store.setChatActive(chat, false).catch(() => {});
    } else if (kind === "group" && (status === "member" || status === "administrator")) {
      await store.upsertChat(chat, kind);
      await messenger.send(chat, WELCOME).catch(() => {});
    }
    return;
  }

  const msg = update.message;
  if (!msg || msg.chat.type === "channel") return;
  const chat: ChatRef = { channel: "telegram", id: String(msg.chat.id) };
  if (msg.migrate_to_chat_id) {
    await store.moveChat(chat, String(msg.migrate_to_chat_id));
    return;
  }
  const text = msg.text;
  if (!text || msg.from?.is_bot) return;
  const kind: ChatKind = msg.chat.type === "private" ? "private" : "group";
  const isCommand = text.trimStart().startsWith("/");
  // In groups, only commands are ours to look at.
  if (kind === "group" && !isCommand) return;

  // Never keep a secret key around: delete it (if we can) and warn.
  if (containsSecretKey(text)) {
    await messenger.remove(chat, String(msg.message_id));
    await messenger.send(chat, SECRET_WARNING).catch(() => {});
    return;
  }

  await store.upsertChat(chat, kind);
  if (!isCommand) {
    await messenger.send(chat, reply("I only understand commands. Send /help to see them.")).catch(() => {});
    return;
  }
  const parsed = parseCommand(text);
  if (!parsed) return; // a command for another bot
  const userId = msg.from ? String(msg.from.id) : null;
  const say = (m: OutMessage) => messenger.send(chat, m).catch(() => {});

  switch (parsed.cmd) {
    case "start": {
      const payload = parsed.args[0] ?? "";
      const m = /^circle_(\d{1,9})$/.exec(payload);
      if (m) await link(deps, chat, Number(m[1]), say);
      else await say(kind === "group" ? WELCOME : HELP);
      return;
    }
    case "link": {
      const id = circleNumber(parsed.args[0]);
      if (id === null) {
        await say(reply("Send the circle's number after /link, e.g. /link 24. It's in the circle's web address: …/circle/24."));
        return;
      }
      await link(deps, chat, id, say);
      return;
    }
    case "unlink":
    case "stop": {
      const id = parsed.args[0] ? circleNumber(parsed.args[0]) : null;
      if (parsed.args[0] && id === null) {
        await say(reply("Send /unlink on its own to stop all updates here, or /unlink 24 for one circle."));
        return;
      }
      const removed = await store.unfollow(chat, id);
      await say(
        reply(
          removed === 0
            ? "This chat isn't following that circle."
            : id === null
              ? "Done. This chat won't get circle updates any more."
              : `Done. This chat won't get updates about circle ${id} any more.`,
        ),
      );
      return;
    }
    case "status": {
      const asked = circleNumber(parsed.args[0]);
      const ids = asked !== null ? [asked] : await store.chatFollows(chat);
      if (!ids.length) {
        await say(reply("This chat isn't following a circle yet. Send /link and its number, e.g. /link 24."));
        return;
      }
      for (const id of ids.slice(0, 5)) {
        const c = await readOrExplain(deps, id, say);
        if (c) await showStatus(deps, chat, c);
      }
      return;
    }
    case "mywallet": {
      if (!userId) return;
      const arg = parsed.args[0];
      if (!arg) {
        const current = await store.getWallet("telegram", userId);
        await say(
          reply(
            current
              ? `Your linked wallet is ${current.slice(0, 4)}…${current.slice(-4)}. Send /mywallet off to unlink it.`
              : "Send /mywallet and your wallet's public address (it starts with G). I use it only for /mypayout and private reminders.",
          ),
        );
        return;
      }
      if (/^(off|remove|unlink|none)$/i.test(arg)) {
        await store.setWallet("telegram", userId, null);
        await say(reply("Done. Your wallet is no longer linked."));
        return;
      }
      if (!StrKey.isValidEd25519PublicKey(arg)) {
        await say(reply("That isn't a wallet address. Send the public address, which starts with G and is 56 characters long. Never send a secret key."));
        return;
      }
      await store.setWallet("telegram", userId, arg);
      await say(
        reply(
          `Linked ${arg.slice(0, 4)}…${arg.slice(-4)} to you.\n\nI can't check that it's yours, so I use it only for /mypayout and private reminders, nothing else.` +
            (kind === "private" ? "" : ` For private reminders, open a chat with me: t.me/${config.bot.telegramUsername}`),
        ),
      );
      return;
    }
    case "mypayout": {
      if (!userId) return;
      const address = await store.getWallet("telegram", userId);
      if (!address) {
        await say(reply("Link your wallet first: send /mywallet and its public address (it starts with G)."));
        return;
      }
      const ids = await store.chatFollows(chat);
      if (!ids.length) {
        await say(reply("This chat isn't following a circle yet. Send /link and its number, e.g. /link 24."));
        return;
      }
      let found = 0;
      for (const id of ids.slice(0, 5)) {
        const c = await readOrExplain(deps, id, say);
        const turn = c ? c.members.findIndex((m) => m.address === address) : -1;
        if (c && turn >= 0) {
          found++;
          await say(payoutInfoMessage(c, turn));
        }
      }
      if (!found) await say(reply("Your linked wallet isn't a member of the circles this chat follows."));
      return;
    }
    case "help":
      await say(HELP);
      return;
    default:
      await say(reply("I don't know that one. Send /help to see what I can do."));
  }
}

async function readOrExplain(deps: CommandDeps, id: number, say: (m: OutMessage) => Promise<unknown>): Promise<CircleView | null> {
  try {
    return await deps.readCircle(id);
  } catch (e) {
    await say(
      reply(
        e instanceof CircleReadError && e.kind === "not-found"
          ? `There's no circle ${id}. Check the number in the circle's web address.`
          : "I couldn't reach Stellar just now. Please try again in a minute.",
      ),
    );
    return null;
  }
}

async function link(deps: CommandDeps, chat: ChatRef, id: number, say: (m: OutMessage) => Promise<unknown>) {
  const c = await readOrExplain(deps, id, say);
  if (!c) return;
  await deps.store.follow(chat, id);
  // The first state seen becomes the baseline, so the next tick only reports what changes after this.
  if (!(await deps.store.circleStates([id])).has(id)) await deps.store.saveCircleState(c);
  await say(reply(`This chat now follows circle ${id}. I'll keep the message below up to date as payments arrive, and post before deadlines and when the pot is paid out.`));
  await showStatus(deps, chat, c);
}
