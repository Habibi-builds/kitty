/**
 * Circles as JSON. Amounts are bigints, which JSON can't hold, so they travel
 * as {"$n": "123"} and come back as bigints. Used by the circle API and by the
 * browser's cache of circles.
 */
export const toJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? { $n: x.toString() } : x));

export const fromJson = <T>(s: string): T =>
  JSON.parse(s, (_k, x) => (x && typeof x === "object" && typeof x.$n === "string" ? BigInt(x.$n) : x)) as T;
