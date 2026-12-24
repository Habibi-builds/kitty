/**
 * Spotting a Stellar secret key in a message, so the bot can delete it and
 * warn the sender. Only checks the text it is given; nothing is stored.
 *
 * A secret key is "S" plus 55 letters A–Z and digits 2–7, with a built-in
 * checksum. Checking the checksum (StrKey) keeps random text from tripping it.
 */
import { StrKey } from "@stellar/stellar-sdk";

const SHAPE = /(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/g;

export function containsSecretKey(text: string): boolean {
  // People sometimes paste keys in lower case or with spaces in them.
  const variants = [text, text.toUpperCase(), text.replace(/\s+/g, "").toUpperCase()];
  for (const v of variants) {
    for (const match of v.match(SHAPE) ?? []) {
      if (StrKey.isValidEd25519SecretSeed(match)) return true;
    }
  }
  return false;
}
