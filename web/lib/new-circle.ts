/**
 * "Start your own circle" (/new): the choices and the arithmetic, as plain
 * functions so they're easy to test. No network, no SDK.
 */
import { isWalletAddress } from "./address";
import { config } from "./config";
import { formatDuration } from "./format";

const UNIT = BigInt(10) ** BigInt(config.token.decimals);

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 20;
/** The contract refuses any turn fee above 20% (2000 basis points). */
export const MAX_FEE_BPS = 2_000;
/** Largest contribution the form accepts, in KUSD. */
export const MAX_KUSD = 1_000_000;

/* ---------- amount ---------- */

export const AMOUNT_PRESETS = [10, 50, 100, 500] as const;

/** "12.5" → 125000000n (KUSD's smallest unit); null if not a positive amount with at most 2 decimals. */
export function parseKusd(text: string): bigint | null {
  const t = text.trim().replace(/,/g, "");
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const value = BigInt(m[1]) * UNIT + BigInt((m[2] ?? "").padEnd(2, "0")) * (UNIT / BigInt(100));
  if (value <= BigInt(0) || value > BigInt(MAX_KUSD) * UNIT) return null;
  return value;
}

/* ---------- schedule ---------- */

export type RoundKind = "daily" | "weekly" | "monthly" | "demo";

const HOUR = 3_600;
const DAY = 86_400;

export const ROUNDS: Record<RoundKind, { label: string; secs: number; every: string; grace: number[]; defaultGrace: number }> = {
  daily: { label: "Daily", secs: DAY, every: "a day", grace: [0, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR], defaultGrace: 6 * HOUR },
  weekly: { label: "Weekly", secs: 7 * DAY, every: "a week", grace: [0, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY], defaultGrace: DAY },
  monthly: { label: "Monthly (30 days)", secs: 30 * DAY, every: "a month", grace: [0, DAY, 3 * DAY, 7 * DAY], defaultGrace: 3 * DAY },
  demo: { label: "Demo: 2 minutes", secs: 120, every: "every 2 minutes", grace: [0, 30, 60, 120], defaultGrace: 60 },
};

/** "1 day", "6 hours", "30 seconds", "None". */
export function graceLabel(secs: number): string {
  if (secs === 0) return "None";
  if (secs % DAY === 0) return `${secs / DAY} day${secs === DAY ? "" : "s"}`;
  if (secs % HOUR === 0) return `${secs / HOUR} hour${secs === HOUR ? "" : "s"}`;
  if (secs % 60 === 0) return `${secs / 60} minute${secs === 60 ? "" : "s"}`;
  if (secs < 60) return `${secs} seconds`;
  return formatDuration(secs);
}

/* ---------- Fair Turns ---------- */

export type FeePlan = "off" | "gentle" | "standard" | "custom";

/** Fees falling evenly from `firstBps` on turn 1 to 0 on the last turn. */
export function falling(firstBps: number, n: number): number[] {
  if (n < 2) return Array(n).fill(0);
  return Array.from({ length: n }, (_, i) => Math.round((firstBps * (n - 1 - i)) / (n - 1)));
}

export function presetFees(plan: Exclude<FeePlan, "custom">, n: number): number[] {
  if (plan === "gentle") return falling(200, n);
  if (plan === "standard") return falling(400, n);
  return Array(n).fill(0);
}

/** "2.5" (percent) → 250 basis points; null unless 0–20 with at most 1 decimal. */
export function parsePercent(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d)?$/.test(t)) return null;
  const bps = Math.round(Number(t) * 100);
  return bps >= 0 && bps <= MAX_FEE_BPS ? bps : null;
}

export const percentText = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 10 === 0 ? 1 : 2)}%`;

/** The pot, each turn's fee, and what that turn receives if everyone pays. */
export function payouts(contribution: bigint, feesBps: number[]): { pot: bigint; fee: bigint; gets: bigint }[] {
  const pot = contribution * BigInt(feesBps.length);
  return feesBps.map((bps) => {
    const fee = (pot * BigInt(bps)) / BigInt(10_000);
    return { pot, fee, gets: pot - fee };
  });
}

/* ---------- members ---------- */

export interface MemberRow {
  id: string;
  address: string;
  name: string;
  /** The organizer's own wallet (the "Include me" row). */
  me?: boolean;
}

/** A problem with one row's address, or null. Empty rows say nothing until `strict`. */
export function addressProblem(rows: MemberRow[], i: number, strict = false): string | null {
  const a = rows[i].address.trim();
  if (!a) return strict ? "Paste this member's wallet address, or remove the row." : null;
  if (a.startsWith("S") && a.length === 56) return "That's a secret key. Never share it: paste the public address, which starts with G.";
  if (!isWalletAddress(a)) return "That isn't a wallet address. It starts with G and is 56 characters long.";
  const first = rows.findIndex((r) => r.address.trim() === a);
  if (first < i) return `Turn ${first + 1} already has this address.`;
  return null;
}

/* ---------- the invite ---------- */

export function inviteMessage(opts: { circleId: number; members: number; amount: string; round: RoundKind }): string {
  const url = `${config.siteUrl}/circle/${opts.circleId}`;
  const r = ROUNDS[opts.round];
  const often = opts.round === "demo" ? `${opts.amount} every 2 minutes` : `${opts.amount} ${r.every}`;
  return (
    `Join our savings circle on Kitty! ${opts.members} of us, ${often}, and the pot rotates so everyone gets a turn.\n\n` +
    `Open ${url} and connect your Stellar wallet (set to Testnet). New to Kitty? Tap Get test money first. ` +
    `Then tap Join: it takes a ${opts.amount} deposit that comes back at the end. Test money only.`
  );
}
