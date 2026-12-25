/**
 * Creating a circle: the organizer's wallet signs create_circle.
 *
 * Same steps as the other actions (lib/actions.ts): built with the Kitty
 * bindings, simulated first so a refusal is explained before the wallet
 * opens, signed, sent and confirmed. The new circle's id is the contract's
 * return value.
 *
 * This file loads the Stellar SDK; the page imports it on demand.
 */
import { Client } from "@kitty/client";
import { scValToNative } from "@stellar/stellar-sdk";
import { config } from "./config";
import { explainError, FALLBACK, sentenceForContractName } from "./errors";
import { ActionError, sendAndConfirm, simulationProblem, type ActionPhase } from "./actions";

export interface NewCircle {
  organizer: string;
  /** Turn order: members[0] gets the first pot. */
  members: string[];
  /** Per round, in KUSD's smallest unit (7 decimals). */
  contribution: bigint;
  roundSecs: number;
  graceSecs: number;
  /** Fee on each turn's pot, in basis points (100 = 1%), at most 2000. */
  feesBps: number[];
}

export async function createCircle(
  spec: NewCircle,
  sign: (xdr: string) => Promise<string>,
  onPhase: (phase: ActionPhase) => void = () => {},
): Promise<{ hash: string; circleId: number }> {
  onPhase("preparing");
  try {
    const kitty = new Client({
      contractId: config.kittyContractId,
      networkPassphrase: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
      publicKey: spec.organizer,
      signTransaction: async (xdr) => {
        onPhase("signing");
        return { signedTxXdr: await sign(xdr), signerAddress: spec.organizer };
      },
    });
    const tx = await kitty.create_circle({
      organizer: spec.organizer,
      token: config.token.contractId,
      contribution: spec.contribution,
      members: spec.members,
      round_secs: BigInt(spec.roundSecs),
      grace_secs: BigInt(spec.graceSecs),
      turn_fee_bps: spec.feesBps,
    });

    const refused = simulationProblem(tx.simulation);
    if (refused) throw new ActionError(refused);
    const outcome = tx.result;
    if (outcome.isErr()) throw new ActionError(sentenceForContractName(outcome.unwrapErr().message) ?? FALLBACK);

    await tx.sign();
    if (!tx.signed) throw new ActionError(FALLBACK);
    onPhase("sending");
    const { hash, returnValue } = await sendAndConfirm(tx.signed);
    const circleId = returnValue ? Number(scValToNative(returnValue)) : NaN;
    if (!Number.isInteger(circleId)) throw new ActionError("Your circle was created, but its number couldn't be read. Check your wallet's history.");
    return { hash, circleId };
  } catch (e) {
    if (e instanceof ActionError) throw e;
    throw new ActionError(explainError(e));
  }
}
