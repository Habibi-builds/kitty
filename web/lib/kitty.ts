/**
 * Reading circles from the chain.
 *
 * Uses the generated Kitty bindings (packages/kitty-client) over Stellar RPC.
 * Every call here is a read-only simulation: no wallet, no signing, no fees,
 * so it works for any visitor.
 */
import { Client, type Circle, type MemberState } from "@kitty/client";
import { config } from "./config";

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

let client: Client | null = null;
function getClient(): Client {
  client ??= new Client({
    contractId: config.kittyContractId,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
  return client;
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

function toView(id: number, c: Circle, coverageBps: number): CircleView {
  return {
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
    coverageBps,
  };
}

/** Read one circle and its coverage. Throws CircleReadError. */
export async function readCircle(id: number): Promise<CircleView> {
  const kitty = getClient();
  let circleTx, coverageTx;
  try {
    [circleTx, coverageTx] = await Promise.all([
      kitty.get_circle({ circle_id: id }),
      kitty.coverage_bps({ circle_id: id }),
    ]);
  } catch (e) {
    // A contract error during simulation surfaces as a thrown error whose
    // message carries "Error(Contract, #1)" for CircleNotFound.
    const msg = e instanceof Error ? e.message : String(e);
    if (/Error\(Contract, #1\)/.test(msg)) {
      throw new CircleReadError("not-found", `Circle ${id} does not exist`);
    }
    throw new CircleReadError("network", msg);
  }

  const circle = circleTx.result;
  if (circle.isErr()) {
    throw new CircleReadError("not-found", `Circle ${id} does not exist`);
  }
  const coverage = coverageTx.result;
  const coverageBps = coverage.isOk() ? Number(coverage.unwrap()) : 0;
  return toView(id, circle.unwrap(), coverageBps);
}
