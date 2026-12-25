/**
 * Turning any failure (contract, token, wallet, network) into one plain
 * English sentence. Raw codes never reach the screen.
 */

/**
 * A failure that is already a plain sentence for people (for example, the
 * wallet is on a different account). explainError passes it through as is.
 */
export class PlainError extends Error {}

/** Every Kitty contract error, by its code and its name in the bindings. */
const contractErrors: Record<number, { name: string; sentence: string }> = {
  1: { name: "CircleNotFound", sentence: "This circle doesn't exist." },
  2: { name: "InvalidMemberCount", sentence: "A circle needs between 2 and 20 members." },
  3: { name: "DuplicateMember", sentence: "The same wallet is listed twice in this circle." },
  4: { name: "InvalidContribution", sentence: "The payment amount has to be more than zero." },
  5: { name: "InvalidRoundSecs", sentence: "A round has to last longer than zero seconds." },
  6: { name: "FeeListLengthMismatch", sentence: "Every member needs exactly one turn fee." },
  7: { name: "FeeTooHigh", sentence: "A turn fee can't be more than 20% of the pot." },
  8: { name: "NotMember", sentence: "This wallet isn't one of this circle's members." },
  9: { name: "AlreadyJoined", sentence: "You've already joined this circle." },
  10: { name: "NotJoined", sentence: "You haven't joined this circle, so there's no deposit to give back." },
  11: { name: "NotForming", sentence: "This circle has already started, so joining and leaving are closed." },
  12: { name: "NotActive", sentence: "This circle isn't running a round right now, so there's nothing to pay." },
  13: { name: "AlreadyPaid", sentence: "You've already paid this round." },
  14: {
    name: "TooEarly",
    sentence: "It's too early to pay out: someone still hasn't paid and the late-payment window is open.",
  },
  15: { name: "Overflow", sentence: "The amounts got too large for the circle to handle. Nothing changed." },
};

const byName = new Map(Object.values(contractErrors).map((e) => [e.name, e.sentence]));

export const FALLBACK = "Something went wrong and nothing was sent. Please try again.";

/** Text of anything thrown: Error, the kit's {code, message}, strings, objects. */
export function rawText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  if (e && typeof e === "object") {
    const o = e as Record<string, unknown>;
    if (typeof o.message === "string") return o.message;
    try {
      return JSON.stringify(e);
    } catch {
      return String(e);
    }
  }
  return String(e);
}

/**
 * Errors raised by the KUSD token contract itself (Stellar Asset Contract).
 * They share the "Error(Contract, #n)" form with Kitty's, so callers must
 * first establish that the token raised them.
 */
export function explainTokenError(code: number): string {
  if (code === 10) return "You don't have enough KUSD for this. Use Get test money, then try again.";
  if (code === 13) return "Your wallet can't hold KUSD yet. Use Get test money to set it up, then try again.";
  if (code === 11 || code === 12) return "Your wallet isn't allowed to move KUSD right now.";
  return "The KUSD token refused this transfer, so nothing was sent.";
}

/** A contract error name from the bindings ("AlreadyPaid") → sentence, if known. */
export function sentenceForContractName(name: string): string | undefined {
  return byName.get(name);
}

/**
 * The plain-English reason something failed.
 * Order matters: wallet and token problems are checked before contract codes,
 * because the KUSD token reports its own errors with the same "#10"/"#13" form.
 */
export function explainError(e: unknown): string {
  if (e instanceof PlainError) return e.message;
  const text = rawText(e);

  // The person said no, or closed the wallet window.
  if (/declin|reject|denied|cancel|closed the modal|user closed|not allowed by the user/i.test(text)) {
    return "You cancelled in your wallet, so nothing was sent.";
  }
  // The token itself refused the transfer.
  if (/balance is not sufficient|insufficient balance|resulting balance is not within/i.test(text)) {
    return "You don't have enough KUSD for this. Use Get test money, then try again.";
  }
  if (/trustline entry is missing|trustline.*missing|no trustline/i.test(text)) {
    return "Your wallet can't hold KUSD yet. Use Get test money to set it up, then try again.";
  }
  // Network fees and missing accounts.
  if (/tx_insufficient_balance|insufficient_fee|txInsufficientBalance|insufficient funds for fee|not enough to pay for the transaction fee/i.test(text)) {
    return "Your wallet needs a little test XLM to pay the network fee. Use Get test money first.";
  }
  if (/Account not found|account.*does not exist|op_no_source_account|tx_no_source_account/i.test(text)) {
    return "This wallet doesn't exist on the test network yet. Use Get test money to create it.";
  }
  if (/network passphrase|wrong network|different network|network mismatch/i.test(text)) {
    return "Your wallet is on a different network. Switch it to Testnet and try again.";
  }
  if (/tx_bad_seq|bad_seq/i.test(text)) {
    return "Your wallet sent two things at once. Wait a moment and try again.";
  }
  if (/expired|tx_too_late/i.test(text)) {
    return "The request took too long to sign and expired. Please try again.";
  }

  // A Kitty contract error, by number or by name.
  const code = text.match(/Error\(Contract, #(\d+)\)/);
  if (code && contractErrors[Number(code[1])]) return contractErrors[Number(code[1])].sentence;
  for (const [name, sentence] of byName) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return sentence;
  }

  if (/Failed to fetch|NetworkError|ECONN|ETIMEDOUT|timeout|503|502|504/i.test(text)) {
    return "Couldn't reach the Stellar test network. Check your connection and try again.";
  }
  if (/no wallet|wallet is not installed|not installed|not available/i.test(text)) {
    return "That wallet isn't available in this browser. Install it, or pick another wallet.";
  }
  return FALLBACK;
}
