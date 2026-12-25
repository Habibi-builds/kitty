/**
 * What a circle looks like to the app, and the pure logic around it.
 *
 * Nothing here talks to the network or loads the Stellar SDK, so any page can
 * import these types and helpers without paying for the SDK. Reading from the
 * chain lives in ./kitty-read.ts, which the browser loads only when it needs it.
 */
import type { Circle, MemberState } from "@kitty/client";

export type CircleStatus = "Forming" | "Active" | "Completed" | "WoundDown";

export interface MemberView {
  address: string;
  /** 0-based turn index (the round in which this member receives). */
  turn: number;
  joined: boolean;
  paidThisRound: boolean;
  received: boolean;
  deposit: bigint;
  poolDebt: bigint;
  missedCount: number;
  totalPaidIn: bigint;
  totalReceived: bigint;
}

export interface CircleView {
  id: number;
  status: CircleStatus;
  organizer: string;
  contribution: bigint;
  roundSecs: number;
  graceSecs: number;
  feesBps: number[];
  members: MemberView[];
  joinedCount: number;
  /** 0-based current round; equals the number of rounds settled. */
  round: number;
  /** Unix seconds (ledger time) when the current round started. */
  roundStart: number;
  pool: bigint;
  balance: bigint;
  coverageBps: number;
  /**
   * The ledger in which this state was written (0 if unknown). Lets the page
   * ignore a slow read that comes back older than what it already shows.
   */
  ledger: number;
  /**
   * Names the organizer gave members, in turn order (null = no name). Not on
   * the chain: attached by the server from Kitty's database (lib/server/member-names.ts).
   */
  names?: (string | null)[];
}

/** Why a read failed, in terms the page can explain. */
export class CircleReadError extends Error {
  constructor(
    public readonly kind: "not-found" | "network",
    message: string,
  ) {
    super(message);
  }
}

/** A circle id from the URL, or null if it can't be one (ids are u32). */
export function parseCircleId(rawId: string): number | null {
  return /^\d+$/.test(rawId) && Number(rawId) <= 0xffffffff ? Number(rawId) : null;
}

function toMember(m: MemberState, turn: number): MemberView {
  return {
    address: m.addr,
    turn,
    joined: m.joined,
    paidThisRound: m.paid_this_round,
    received: m.received,
    deposit: BigInt(m.deposit),
    poolDebt: BigInt(m.pool_debt),
    missedCount: Number(m.missed_count),
    totalPaidIn: BigInt(m.total_paid_in),
    totalReceived: BigInt(m.total_received),
  };
}

/** Turn the contract's stored Circle into the app's view of it. */
export function toView(id: number, c: Circle, ledger: number): CircleView {
  const view: Omit<CircleView, "coverageBps"> = {
    id,
    status: c.status.tag,
    organizer: c.organizer,
    contribution: BigInt(c.contribution),
    roundSecs: Number(c.round_secs),
    graceSecs: Number(c.grace_secs),
    feesBps: c.turn_fee_bps.map(Number),
    members: c.members.map(toMember),
    joinedCount: Number(c.joined_count),
    round: Number(c.round),
    roundStart: Number(c.round_start),
    pool: BigInt(c.pool),
    balance: BigInt(c.balance),
    ledger,
  };
  return { ...view, coverageBps: coverageBps(view) };
}

const BPS = BigInt(10_000);

/**
 * How much of what's still owed is protected, in basis points (10,000 = 100%).
 *
 * The same formula as the contract's `coverage_bps`, worked out here from the
 * circle itself so a refresh needs one read instead of two:
 *   protection  = the pool + the deposits of members who have received
 *   outstanding = (members who have received) × contribution × (rounds left)
 * Integer maths throughout, rounded down like the contract.
 */
export function coverageBps(c: Pick<CircleView, "members" | "round" | "pool" | "contribution">): number {
  let received = BigInt(0);
  let protection = c.pool;
  for (const m of c.members) {
    if (m.received) {
      received += BigInt(1);
      protection += m.deposit;
    }
  }
  const n = c.members.length;
  const roundsLeft = BigInt(Math.max(0, n - c.round));
  const outstanding = received * c.contribution * roundsLeft;
  if (outstanding === BigInt(0)) return 10_000;
  const bps = (protection * BPS) / outstanding;
  return Number(bps < BPS ? bps : BPS);
}
