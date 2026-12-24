import { createHash, timingSafeEqual } from "node:crypto";

/**
 * True when `given` equals `expected`, compared in constant time so the
 * answer's timing doesn't reveal how much of a guess was right. An empty or
 * missing expected value never matches.
 */
export function sameSecret(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected) return false;
  // Hash both to equal lengths first; timingSafeEqual needs same-size inputs.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
