/**
 * "Get test money": everything a fresh testnet wallet needs to use Kitty.
 *
 * 1. No account yet?   Friendbot creates it with free test XLM (for fees).
 * 2. Can't hold KUSD?  The wallet signs a change-trust transaction.
 * 3. Then the server route /api/faucet sends 1,000 KUSD.
 */
import { Asset, BASE_FEE, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { config } from "./config";
import { readAccount, type AccountInfo } from "./account";
import { explainError, rawText } from "./errors";
import { ActionError } from "./actions";

export type TestMoneyStep = "creating" | "signing" | "sending" | "minting";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function createAccount(address: string): Promise<void> {
  const res = await fetch(`${config.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
  // 400 means it already exists, which is what we wanted anyway.
  if (!res.ok && res.status !== 400) {
    throw new ActionError("The test network's free XLM service didn't answer. Please try again in a minute.");
  }
  // Wait until Horizon sees the new account.
  for (let i = 0; i < 10; i++) {
    if ((await readAccount(address)).exists) return;
    await sleep(1500);
  }
  throw new ActionError("Your test account is taking a while to appear. Please try again in a minute.");
}

async function addTrustline(address: string, sign: (xdr: string) => Promise<string>, onStep: (s: TestMoneyStep) => void) {
  const server = new rpc.Server(config.rpcUrl);
  // A just-created account can take a few seconds to reach the RPC server.
  let source: Awaited<ReturnType<typeof server.getAccount>> | null = null;
  for (let i = 0; i < 8 && !source; i++) {
    try {
      source = await server.getAccount(address);
    } catch (e) {
      if (i === 7) throw e;
      await sleep(1500);
    }
  }
  if (!source) throw new ActionError("Your test account is taking a while to appear. Please try again in a minute.");
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(config.token.code, config.token.issuer) }))
    .setTimeout(300)
    .build();

  onStep("signing");
  const signed = await sign(tx.toXDR());
  onStep("sending");
  const signedTx = TransactionBuilder.fromXDR(signed, config.networkPassphrase);
  let sent = await server.sendTransaction(signedTx);
  // The network may ask us to resend when it is busy.
  for (let i = 0; i < 5 && sent.status === "TRY_AGAIN_LATER"; i++) {
    await sleep(2000);
    sent = await server.sendTransaction(signedTx);
  }
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    console.warn("trustline send failed:", sent.status, sent.errorResult?.toXDR("base64"));
    throw new ActionError(explainError(sent.errorResult?.result().switch().name ?? sent.status));
  }
  const final = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (final.status !== "SUCCESS") {
    console.warn("trustline transaction ended as", final.status, sent.hash);
    throw new ActionError("Adding KUSD to your wallet didn't go through. Please try again.");
  }
}

/**
 * Run whichever steps this account still needs. Returns the faucet payment hash.
 * Throws ActionError with a plain sentence.
 */
export async function getTestMoney({
  address,
  account,
  sign,
  onStep,
  faucetUrl = "/api/faucet",
}: {
  address: string;
  account: AccountInfo | null;
  sign: (xdr: string) => Promise<string>;
  onStep: (s: TestMoneyStep) => void;
  faucetUrl?: string;
}): Promise<{ hash: string }> {
  try {
    let info = account ?? (await readAccount(address));
    const wasMissing = !info.exists;
    if (!info.exists) {
      onStep("creating");
      await createAccount(address);
      info = await readAccount(address);
    }
    if (info.kusd === null) {
      // Wallets refresh their balances on their own schedule. Asking a wallet
      // to sign seconds after the account was created can make it think the
      // account still has no XLM for the fee, so give it a moment first.
      if (wasMissing) await sleep(6000);
      try {
        await addTrustline(address, sign, onStep);
      } catch (e) {
        if (!(e instanceof ActionError) && /insufficient funds|not enough to pay|fee/i.test(rawText(e))) {
          throw new ActionError(
            "Your wallet hasn't caught up with your new test XLM yet. Wait a few seconds, then click Get test money again.",
          );
        }
        throw e;
      }
    }

    onStep("minting");
    const res = await fetch(faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address }),
    });
    const body = (await res.json().catch(() => ({}))) as { hash?: string; error?: string };
    if (!res.ok || !body.hash) throw new ActionError(body.error ?? "The test money service didn't answer. Please try again.");
    return { hash: body.hash };
  } catch (e) {
    if (e instanceof ActionError) throw e;
    console.warn("get test money failed:", rawText(e));
    throw new ActionError(explainError(e));
  }
}
