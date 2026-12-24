import { config } from "./config";

const UNIT = BigInt(10) ** BigInt(config.token.decimals);

/** Token amount (in the token's smallest unit) -> "278.33 KUSD". */
export function formatKusd(amount: bigint, opts: { signed?: boolean } = {}): string {
  const negative = amount < BigInt(0);
  const abs = negative ? -amount : amount;
  const whole = abs / UNIT;
  // Two decimals, rounded half up, only when there is a fraction.
  const hundredths = ((abs % UNIT) * BigInt(100) + UNIT / BigInt(2)) / UNIT;
  let w = whole;
  let h = hundredths;
  if (h === BigInt(100)) {
    w += BigInt(1);
    h = BigInt(0);
  }
  const wholeText = w.toLocaleString("en-US");
  const text = h === BigInt(0) ? wholeText : `${wholeText}.${h.toString().padStart(2, "0")}`;
  const sign = negative ? "−" : opts.signed && amount > BigInt(0) ? "+" : "";
  return `${sign}${text} ${config.token.code}`;
}

/** Exact amount with all decimals, for tooltips. */
export function formatKusdExact(amount: bigint): string {
  const negative = amount < BigInt(0);
  const abs = negative ? -amount : amount;
  const frac = (abs % UNIT).toString().padStart(config.token.decimals, "0").replace(/0+$/, "");
  return `${negative ? "−" : ""}${(abs / UNIT).toLocaleString("en-US")}${frac ? "." + frac : ""} ${config.token.code}`;
}

/** Basis points -> "4%" or "2.5%". */
export function formatPercent(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

/** "GDIEAKK6…IZY4" */
export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** Seconds -> "6d 4h", "4h 12m", "12:30", "0:05". */
export function formatDuration(totalSecs: number): string {
  const s = Math.max(0, Math.floor(totalSecs));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

/** Spoken form for screen readers: "12 minutes 30 seconds". */
export function durationLabel(totalSecs: number): string {
  const s = Math.max(0, Math.floor(totalSecs));
  const parts: string[] = [];
  const units: [number, string][] = [
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
    [1, "second"],
  ];
  let rest = s;
  for (const [size, name] of units) {
    const n = Math.floor(rest / size);
    rest %= size;
    if (n > 0 && parts.length < 2) parts.push(`${n} ${name}${n === 1 ? "" : "s"}`);
  }
  return parts.length ? parts.join(" ") : "0 seconds";
}

export function memberName(turn: number): string {
  return `Member ${turn + 1}`;
}

/** The public record (block explorer) page for a transaction. */
export const txUrl = (hash: string) => `${config.explorerUrl}/tx/${hash}`;
