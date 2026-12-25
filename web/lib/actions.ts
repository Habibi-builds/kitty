/**
 * Writing to a circle: join, leave, pay this round, pay out this round.
 *
 * Each call is built with the generated Kitty bindings, simulated first (so a
 * refusal is explained before the wallet ever opens), signed by the wallet,
 * sent, and confirmed. Signing is passed in, so the same code runs with the
 * browser wallet or with a test signer.
 *
 * This file loads the Stellar SDK; the page imports it on demand.
 */
import { Client } from "@kitty/client";
import { StrKey, scValToNative, rpc, type xdr } from "@stellar/stellar-sdk";
import { config } from "./config";
import { explainError, explainTokenError, FALLBACK, sentenceForContractName } from "./errors";
import type { CircleView } from "./kitty";
import { circleFromMeta, rpcServer } from "./kitty-read";

export type CircleAction = "join" | "leave" | "contribute" | "settle";

/** Where a running action is: preparing, waiting on the wallet, or confirming on the network. */
export type ActionPhase = "preparing" | "signing" | "sending";

/** A failure already phrased for people. */
export class ActionError extends Error {}

export interface ActionResult {
  hash: string;
  /** The circle as the confirmed transaction left it (null if it couldn't be read from the result). */
  circle: CircleView | null;
}

/** How often to ask whether a sent transaction is in a ledger. Ledgers close about every 5 seconds. */
const CONFIRM_EVERY_MS = 400;
const CONFIRM_TIMEOUT_MS = 60_000;

/** Turn a simulation refusal into a sentence: a KUSD problem or a Kitty rule. */
export function simulationProblem(simulation: unknown): string | null {
  const sim = simulation as { error?: string; events?: xdr.DiagnosticEvent[] } | undefined;
  if (!sim || typeof sim.error !== "string") return null;
  const tokenCode = tokenErrorCode(sim.events);
  return tokenCode !== null ? explainTokenError(tokenCode) : explainError(sim.error);
}

export async function runCircleAction({
  action,
  circleId,
  address,
  sign,
  onPhase = () => {},
}: {
  action: CircleAction;
  circleId: number;
  /** The connected wallet; it pays the fee and, for member actions, is the member. */
  address: string;
  sign: (xdr: string) => Promise<string>;
  onPhase?: (phase: ActionPhase) => void;
}): Promise<ActionResult> {
  onPhase("preparing");
  try {
    const kitty = new Client({
      contractId: config.kittyContractId,
      networkPassphrase: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
      publicKey: address,
      signTransaction: async (xdr) => {
        onPhase("signing");
        const signedTxXdr = await sign(xdr);
        return { signedTxXdr, signerAddress: address };
      },
    });

    const args = { circle_id: circleId, member: address };
    const tx =
      action === "join"
        ? await kitty.join(args)
        : action === "leave"
          ? await kitty.leave(args)
          : action === "contribute"
            ? await kitty.contribute(args)
            : await kitty.settle({ circle_id: circleId });

    // Did the dry run refuse? Read the raw simulation error first: it tells a
    // KUSD balance problem apart from a Kitty rule.
    const refused = simulationProblem(tx.simulation);
    if (refused) throw new ActionError(refused);
    const outcome = tx.result;
    if (outcome.isErr()) {
      const name = outcome.unwrapErr().message;
      throw new ActionError(sentenceForContractName(name) ?? FALLBACK);
    }

    // Sign, then send and confirm ourselves: the SDK's own wait backs off
    // (1s, 1.5s, 2.25s, 3.4s...), which can leave a confirmed payment unseen
    // for seconds. Asking every 400ms shows it within about half a second.
    await tx.sign();
    if (!tx.signed) throw new ActionError(FALLBACK);
    onPhase("sending");
    const { hash, ledger, meta } = await sendAndConfirm(tx.signed);
    return { hash, circle: circleFromMeta(meta, circleId, ledger) };
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError(explainError(e));
  }
}

/** Send a signed transaction and wait until it is in a ledger. */
export async function sendAndConfirm(signed: Parameters<rpc.Server["sendTransaction"]>[0]) {
  const server = rpcServer();
  let sent = await server.sendTransaction(signed);
  // The network may ask us to resend when it is busy.
  for (let i = 0; i < 5 && sent.status === "TRY_AGAIN_LATER"; i++) {
    await sleep(1000);
    sent = await server.sendTransaction(signed);
  }
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new ActionError(explainError(sent.errorResult?.result.type ?? sent.status));
  }
  const hash = sent.hash;
  const giveUpAt = Date.now() + CONFIRM_TIMEOUT_MS;
  while (Date.now() < giveUpAt) {
    await sleep(CONFIRM_EVERY_MS);
    let res: rpc.Api.GetTransactionResponse;
    try {
      res = await server.getTransaction(hash);
    } catch {
      continue; // a dropped request: just ask again
    }
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash, ledger: res.ledger, meta: res.resultMetaXdr, returnValue: res.returnValue };
    }
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) throw new ActionError(FALLBACK);
  }
  throw new ActionError("Stellar hasn't confirmed this yet. Check the circle again in a minute before trying again.");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * If the KUSD token raised the error (not Kitty), its error code.
 * Both report "Error(Contract, #n)", and the numbers overlap (#10, #13), so the
 * simulation's diagnostic events are checked for an "error" event emitted by
 * the token contract.
 */
function tokenErrorCode(events: xdr.DiagnosticEvent[] | undefined): number | null {
  for (const ev of events ?? []) {
    try {
      // SDK 17's XDR values expose their fields as properties.
      const e = ev.event;
      const id = e.contractId;
      if (!id || StrKey.encodeContract(id.toBytes()) !== config.token.contractId) continue;
      const [topic, detail] = e.body.v0.topics;
      if (scValToNative(topic) !== "error") continue;
      const v = scValToNative(detail) as { type?: string; code?: number } | undefined;
      return typeof v?.code === "number" ? v.code : -1;
    } catch {
      /* an event we can't read: skip it */
    }
  }
  return null;
}

export { txUrl } from "./format";
