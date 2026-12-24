/**
 * Server-only signing keys, read from environment variables
 * (web/.env.local locally, Vercel env vars when hosted). Never import this
 * from a client component, and never log or return a key.
 */
import { Keypair, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "@/lib/config";

/** The key in `envName`, only if it matches the public address we expect. */
function keyFor(envName: string, expected: string): Keypair | null {
  const secret = process.env[envName];
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) return null;
  const kp = Keypair.fromSecret(secret);
  return kp.publicKey() === expected ? kp : null;
}

export const issuerKey = () => keyFor("KITTY_ISSUER_SECRET", config.token.issuer);
export const organizerKey = () => keyFor("KITTY_TRY_ORGANIZER_SECRET", config.try.organizer);
export const helperAKey = () => keyFor("KITTY_HELPER_A_SECRET", config.try.helperA);
export const helperBKey = () => keyFor("KITTY_HELPER_B_SECRET", config.try.helperB);
export const botKey = () => keyFor("KITTY_BOT_SECRET", config.bot.address);

/** A signing function for one of the server's own accounts. */
export function signerFor(kp: Keypair) {
  return async (xdr: string) => {
    const tx = TransactionBuilder.fromXDR(xdr, config.networkPassphrase);
    tx.sign(kp);
    return tx.toXDR();
  };
}

/**
 * One transaction at a time per account in this server process, so two
 * requests never race for the same sequence number.
 */
const queues = new Map<string, Promise<unknown>>();
export function serially<T>(address: string, work: () => Promise<T>): Promise<T> {
  const prev = queues.get(address) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(work);
  queues.set(address, next);
  return next;
}
