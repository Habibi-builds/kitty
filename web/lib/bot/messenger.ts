/**
 * What the bot says, independent of any one chat app.
 *
 * The circle logic (diff, words, engine) only ever builds `OutMessage`s and
 * hands them to a `Messenger`. Telegram is one Messenger (./telegram.ts);
 * WhatsApp can be another later, without touching the circle logic.
 */

/** Which chat app a chat lives in. */
export type Channel = "telegram";

/** One chat: a group or a private conversation with one person. */
export interface ChatRef {
  channel: Channel;
  /** The app's own id for the chat, as text. */
  id: string;
}

/** A button that opens a web page. */
export interface LinkButton {
  label: string;
  url: string;
}

/**
 * A message. `text` is plain text where **double asterisks** mark bold, the
 * only formatting the bot uses; each Messenger turns that into its own format.
 */
export interface OutMessage {
  text: string;
  buttons?: LinkButton[];
}

/** Why a send or edit failed, in terms the engine can act on. */
export type SendFailure =
  /** The bot was removed or blocked: stop messaging this chat. */
  | { kind: "gone" }
  /** The chat moved to a new id (Telegram group upgraded to a supergroup). */
  | { kind: "moved"; newId: string }
  /** Too many messages: try again on a later tick. */
  | { kind: "slow-down" }
  /** The message to edit no longer exists: send a new one instead. */
  | { kind: "missing" }
  | { kind: "other"; detail: string };

export class MessengerError extends Error {
  constructor(public failure: SendFailure) {
    super(failure.kind === "other" ? failure.detail : failure.kind);
  }
}

export interface Messenger {
  channel: Channel;
  /** Returns the new message's id. Throws MessengerError. */
  send(chat: ChatRef, message: OutMessage): Promise<string>;
  /** Replace a sent message's text and buttons. Editing to the same text is not an error. */
  edit(chat: ChatRef, messageId: string, message: OutMessage): Promise<void>;
  /** Delete a message (e.g. one that contains a secret key). Returns false if it couldn't. */
  remove(chat: ChatRef, messageId: string): Promise<boolean>;
}
