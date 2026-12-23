/**
 * POST /api/faucet  { "address": "G..." }  →  { "hash": "..." } or { "error": "..." }
 *
 * Sends 1,000 test KUSD from the KUSD issuer to a wallet. Rules:
 * - the address must be a valid Stellar account address (G..., not a contract);
 * - the account must already exist and trust KUSD (the app sets both up first);
 * - at most one payment per address per hour. Checked against the issuer's
 *   public payment history (survives restarts and multiple servers) and an
 *   in-memory guard (stops double clicks racing each other);
 * - the amount is fixed at config.faucet.amount (1,000 KUSD), never more.
 *
 * The issuer secret is read from the KITTY_ISSUER_SECRET environment variable
 * (web/.env.local locally, Vercel env vars when hosted). It is never logged or
 * returned.
 */
import { Asset, BASE_FEE, Horizon, Keypair, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "@/lib/config";
import { readAccount } from "@/lib/account";

const json = (body: object, status = 200) => Response.json(body, { status });

/** Address → time of the last payment sent from this server process. */
const recent = new Map<string, number>();
const inFlight = new Set<string>();

function issuerKeypair(): Keypair | null {
  const secret = process.env.KITTY_ISSUER_SECRET;
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) return null;
  const kp = Keypair.fromSecret(secret);
  // Refuse to run with a key that doesn't issue KUSD.
  return kp.publicKey() === config.token.issuer ? kp : null;
}

/** When the issuer last paid KUSD to this address, from the public record (ms), or null. */
async function lastFaucetPayment(address: string): Promise<number | null> {
  const url = `${config.horizonUrl}/accounts/${address}/payments?order=desc&limit=50`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as {
    _embedded: { records: { type: string; from?: string; to?: string; asset_code?: string; asset_issuer?: string; created_at: string }[] };
  };
  const hit = body._embedded.records.find(
    (r) =>
      r.type === "payment" &&
      r.from === config.token.issuer &&
      r.to === address &&
      r.asset_code === config.token.code &&
      r.asset_issuer === config.token.issuer,
  );
  return hit ? Date.parse(hit.created_at) : null;
}

function waitText(lastMs: number): string {
  const minutes = Math.max(1, Math.ceil((lastMs + config.faucet.everyMs - Date.now()) / 60_000));
  return `This wallet got test money recently. You can ask again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function POST(request: Request) {
  // 1. Validate the request.
  let address: unknown;
  try {
    ({ address } = (await request.json()) as { address?: unknown });
  } catch {
    return json({ error: "The request was not understood." }, 400);
  }
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) {
    return json({ error: "That isn't a valid Stellar wallet address." }, 400);
  }
  if (address === config.token.issuer) {
    return json({ error: "The KUSD issuer can't send test money to itself." }, 400);
  }

  const issuer = issuerKeypair();
  if (!issuer) return json({ error: "Test money isn't available right now. Please try again later." }, 503);

  // 2. One per address per hour.
  const now = Date.now();
  const local = recent.get(address);
  if (local && now - local < config.faucet.everyMs) return json({ error: waitText(local) }, 429);
  if (inFlight.has(address)) return json({ error: "Test money is already on its way to this wallet." }, 429);
  inFlight.add(address);

  try {
    // 3. The account must exist and trust KUSD.
    const account = await readAccount(address);
    if (!account.exists) {
      return json({ error: "This wallet doesn't exist on the test network yet. Create it first." }, 400);
    }
    if (account.kusd === null) {
      return json({ error: "This wallet can't hold KUSD yet. Add KUSD to it first." }, 400);
    }
    const last = await lastFaucetPayment(address);
    if (last && now - last < config.faucet.everyMs) {
      recent.set(address, last);
      return json({ error: waitText(last) }, 429);
    }

    // 4. Send exactly config.faucet.amount KUSD from the issuer (issuing new KUSD).
    const horizon = new Horizon.Server(config.horizonUrl);
    const source = await horizon.loadAccount(issuer.publicKey());
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
      .addOperation(
        Operation.payment({
          destination: address,
          asset: new Asset(config.token.code, config.token.issuer),
          amount: String(config.faucet.amount),
        }),
      )
      .setTimeout(60)
      .build();
    tx.sign(issuer);
    const result = await horizon.submitTransaction(tx);
    recent.set(address, Date.now());
    return json({ hash: result.hash, amount: config.faucet.amount });
  } catch (e) {
    // Log the shape of the failure, never the key.
    console.error("faucet failed:", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Couldn't send test money just now. Please try again in a minute." }, 502);
  } finally {
    inFlight.delete(address);
  }
}
