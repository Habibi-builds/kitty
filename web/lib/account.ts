/**
 * Reading a wallet's account from Horizon: does it exist on testnet, can it
 * hold KUSD (trustline), and how much KUSD and XLM it has.
 *
 * Used by the browser (wallet pill, action checks) and by the faucet route.
 */
import { config } from "./config";

export interface AccountInfo {
  /** False until the account has been funded with XLM at least once. */
  exists: boolean;
  /** Null when the account has no KUSD trustline (it cannot receive KUSD yet). */
  kusd: bigint | null;
  /** Native XLM balance in stroops (7 decimals), 0 when the account doesn't exist. */
  xlm: bigint;
}

/** "123.4500000" → 1234500000n (7-decimal fixed point, as Horizon reports). */
export function parseAmount(s: string): bigint {
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole + frac.padEnd(config.token.decimals, "0").slice(0, config.token.decimals));
}

interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
}

export async function readAccount(address: string, signal?: AbortSignal): Promise<AccountInfo> {
  const res = await fetch(`${config.horizonUrl}/accounts/${address}`, { signal, cache: "no-store" });
  if (res.status === 404) return { exists: false, kusd: null, xlm: BigInt(0) };
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { balances: HorizonBalance[] };
  const kusdLine = body.balances.find(
    (b) => b.asset_code === config.token.code && b.asset_issuer === config.token.issuer,
  );
  const native = body.balances.find((b) => b.asset_type === "native");
  return {
    exists: true,
    kusd: kusdLine ? parseAmount(kusdLine.balance) : null,
    xlm: native ? parseAmount(native.balance) : BigInt(0),
  };
}
