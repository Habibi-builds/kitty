/**
 * Writing to a circle: join, leave, pay this round, pay out this round.
 *
 * Each call is built with the generated Kitty bindings, simulated first (so a
 * refusal is explained before the wallet ever opens), signed by the wallet,
 * sent, and confirmed. Signing is passed in, so the same code runs with the
 * browser wallet or with a test signer.
 */
import { Client } from "@kitty/client";
import { StrKey, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { config } from "./config";
import { explainError, explainTokenError, FALLBACK, sentenceForContractName } from "./errors";

export type CircleAction = "join" | "leave" | "contribute" | "settle";

/** Where a running action is: preparing, waiting on the wallet, or on the network. */
export type ActionPhase = "preparing" | "signing" | "sending";

/** A failure already phrased for people. */
export class ActionError extends Error {}

export interface ActionResult {
  hash: string;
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
        onPhase("sending");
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
    const sim = tx.simulation as { error?: string; events?: xdr.DiagnosticEvent[] } | undefined;
    if (sim && typeof sim.error === "string") {
      const tokenCode = tokenErrorCode(sim.events);
      throw new ActionError(tokenCode !== null ? explainTokenError(tokenCode) : explainError(sim.error));
    }
    const outcome = tx.result;
    if (outcome.isErr()) {
      const name = outcome.unwrapErr().message;
      throw new ActionError(sentenceForContractName(name) ?? FALLBACK);
    }

    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash;
    const status = sent.getTransactionResponse?.status;
    if (!hash || (status && status !== "SUCCESS")) throw new ActionError(FALLBACK);
    return { hash };
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError(explainError(e));
  }
}

/**
 * If the KUSD token raised the error (not Kitty), its error code.
 * Both report "Error(Contract, #n)", and the numbers overlap (#10, #13), so the
 * simulation's diagnostic events are checked for an "error" event emitted by
 * the token contract.
 */
function tokenErrorCode(events: xdr.DiagnosticEvent[] | undefined): number | null {
  for (const ev of events ?? []) {
    try {
      const e = ev.event();
      const id = e.contractId();
      if (!id || StrKey.encodeContract(id as unknown as Buffer) !== config.token.contractId) continue;
      const [topic, detail] = e.body().v0().topics();
      if (scValToNative(topic) !== "error") continue;
      const v = scValToNative(detail) as { type?: string; code?: number } | undefined;
      return typeof v?.code === "number" ? v.code : -1;
    } catch {
      /* an event we can't read: skip it */
    }
  }
  return null;
}

export const txUrl = (hash: string) => `${config.explorerUrl}/tx/${hash}`;
