/**
 * Paying out a round from the bot's own account ("kitty-bot").
 *
 * Anyone may pay out a round once it's ready; the bot does it so a circle
 * keeps moving even when nobody is on the website. Its account holds testnet
 * XLM for fees only, and it only ever signs `settle`, which moves money from
 * the circle to that round's recipient by the contract's rules.
 *
 * Safe to repeat: the transaction is simulated first, and a round that isn't
 * ready (or was already paid out by someone else) is refused there, before
 * anything is signed or sent.
 */
import type { CircleView } from "@/lib/kitty";
import { config } from "@/lib/config";
import { readCircle } from "@/lib/kitty-read";
import { readAccount } from "@/lib/account";
import { ActionError, runCircleAction } from "@/lib/actions";
import { botKey, serially, signerFor } from "@/lib/server/keys";

/** Below 50 XLM (in stroops, 7 decimals), ask friendbot (testnet only) for more. */
const MIN_XLM = BigInt(50) * BigInt(10) ** BigInt(7);

export async function settleAsBot(c: CircleView): Promise<CircleView | null> {
  const kp = botKey();
  if (!kp) throw new Error("KITTY_BOT_SECRET is missing or doesn't match the bot's address");
  try {
    const { circle } = await serially(kp.publicKey(), () =>
      runCircleAction({ action: "settle", circleId: c.id, address: kp.publicKey(), sign: signerFor(kp) }),
    );
    return circle ?? (await readCircle(c.id));
  } catch (e) {
    // Refused in simulation: not ready yet, or someone else paid it out first.
    if (e instanceof ActionError) return null;
    await topUpIfLow(kp.publicKey());
    throw e;
  }
}

/** Testnet only: keep the bot's fee money topped up from friendbot. */
async function topUpIfLow(address: string): Promise<void> {
  try {
    const account = await readAccount(address);
    if (account.exists && account.xlm >= MIN_XLM) return;
    await fetch(`${config.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
  } catch {
    /* best effort; the next tick tries again */
  }
}
