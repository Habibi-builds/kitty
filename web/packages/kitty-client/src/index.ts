import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CDPOGLBDIDK3PV4EZEBGIWGXQZSW6X2OD6MYQJT4N7CX6MYFNGW2PPLS",
  }
} as const


/**
 * Every way a call can be rejected. The number is what clients see on-chain.
 */
export const Errors = {
  /**
   * No circle exists with that id.
   */
  1: {message:"CircleNotFound"},
  /**
   * Member list must have between 2 and 20 entries.
   */
  2: {message:"InvalidMemberCount"},
  /**
   * The same address appears twice in the member list.
   */
  3: {message:"DuplicateMember"},
  /**
   * Contribution must be greater than zero.
   */
  4: {message:"InvalidContribution"},
  /**
   * round_secs must be greater than zero.
   */
  5: {message:"InvalidRoundSecs"},
  /**
   * turn_fee_bps must have exactly one entry per member.
   */
  6: {message:"FeeListLengthMismatch"},
  /**
   * A turn fee is above 2000 bps (20%).
   */
  7: {message:"FeeTooHigh"},
  /**
   * The address is not listed as a member of this circle.
   */
  8: {message:"NotMember"},
  /**
   * The member has already joined.
   */
  9: {message:"AlreadyJoined"},
  /**
   * The member has not joined, so there is nothing to leave.
   */
  10: {message:"NotJoined"},
  /**
   * This action is only possible while the circle is still forming.
   */
  11: {message:"NotForming"},
  /**
   * This action is only possible while the circle is active.
   */
  12: {message:"NotActive"},
  /**
   * The member has already paid this round.
   */
  13: {message:"AlreadyPaid"},
  /**
   * Someone hasn't paid and the round + grace period has not ended yet.
   */
  14: {message:"TooEarly"},
  /**
   * An arithmetic result was too large (should never happen with sane inputs).
   */
  15: {message:"Overflow"}
}


/**
 * The configuration and live state of one circle.
 */
export interface Circle {
  /**
 * The circle's own record of how many tokens the contract holds for it.
 * Always equals pool + all deposits + contributions paid this round.
 */
balance: i128;
  /**
 * Amount each member pays per round (and as a deposit).
 */
contribution: i128;
  /**
 * Extra seconds after a round ends before missed payments can be covered.
 */
grace_secs: u64;
  /**
 * How many members have joined so far.
 */
joined_count: u32;
  /**
 * Members in turn order: members[0] receives in round 0, and so on.
 */
members: Array<MemberState>;
  /**
 * Who created the circle. Stored for information only; has no powers.
 */
organizer: string;
  /**
 * The protection pool: fees, plus any debt repaid to it.
 */
pool: i128;
  /**
 * The current round (0-based). Equals the number of rounds settled.
 */
round: u32;
  /**
 * Length of one round in seconds.
 */
round_secs: u64;
  /**
 * Ledger timestamp when the current round started.
 */
round_start: u64;
  status: Status;
  /**
 * The token everyone pays in (e.g. a Stellar Asset Contract for USDC).
 */
token: string;
  /**
 * Fee in basis points taken from the pot on each turn, by turn index.
 */
turn_fee_bps: Array<u32>;
}

/**
 * The lifecycle of a circle.
 */
export type Status = {tag: "Forming", values: void} | {tag: "Active", values: void} | {tag: "Completed", values: void} | {tag: "WoundDown", values: void};







/**
 * Everything the contract tracks about one member of one circle.
 */
export interface MemberState {
  addr: string;
  /**
 * What is left of their deposit. Starts at one contribution.
 */
deposit: i128;
  /**
 * Has this member joined (paid their deposit)?
 */
joined: boolean;
  /**
 * How many rounds they failed to pay.
 */
missed_count: u32;
  /**
 * Has this member's contribution for the current round been paid?
 * (Also set when a missed payment is covered for them.)
 */
paid_this_round: boolean;
  /**
 * How much the protection pool covered for them that they haven't repaid yet.
 */
pool_debt: i128;
  /**
 * Has this member had their turn (received a payout)?
 */
received: boolean;
  /**
 * Tokens they actually sent in: deposit plus contributions.
 */
total_paid_in: i128;
  /**
 * Tokens the contract actually sent them: payout, refunds, pool share.
 */
total_received: i128;
}





/**
 * One row of `round_status`.
 */
export interface MemberRoundStatus {
  member: string;
  /**
 * Have they paid the current round?
 */
paid: boolean;
  /**
 * Have they already received their payout?
 */
received: boolean;
  /**
 * This member's turn index (the round in which they receive).
 */
turn: u32;
}

export interface Client {
  /**
   * Construct and simulate a join transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Join a circle by paying a deposit of one contribution.
   * Joining means agreeing to your turn position and its fee.
   * When the last member joins, the circle starts (round 0 begins now).
   */
  join: ({circle_id, member}: {circle_id: u32, member: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a leave transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Leave a circle that hasn't started yet and get the full deposit back.
   * This stops deposits from being locked forever if someone never joins.
   */
  leave: ({circle_id, member}: {circle_id: u32, member: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a settle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Close the current round and pay the pot to this round's recipient.
   * 
   * Anyone can call this (no authorization needed). It is allowed:
   * * immediately, if every member has paid this round, or
   * * once `round_start + round_secs + grace_secs` has passed.
   * 
   * Steps:
   * 1. Cover each missed payment from the member's own deposit, then from
   * the protection pool. If that is not possible, wind the circle down.
   * 2. Take the turn fee into the pool, settle the recipient's debts,
   * and pay them the rest.
   * 3. Move to the next round, or finish the circle after the last one.
   */
  settle: ({circle_id}: {circle_id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a contribute transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pay this round's contribution. Each member can pay once per round.
   */
  contribute: ({circle_id, member}: {circle_id: u32, member: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_circle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The full configuration and state of a circle.
   */
  get_circle: ({circle_id}: {circle_id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Circle>>>

  /**
   * Construct and simulate a coverage_bps transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * How well the members still waiting for their turn are protected,
   * in basis points (10000 = fully covered).
   * 
   * The risk is that members who already received stop paying.
   * * protection  = remaining deposits of those who received + the pool
   * * outstanding = (number who received) * contribution * (rounds left)
   */
  coverage_bps: ({circle_id}: {circle_id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u32>>>

  /**
   * Construct and simulate a round_status transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * For each member: their turn, whether they paid this round, and whether
   * they have received their payout.
   */
  round_status: ({circle_id}: {circle_id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Array<MemberRoundStatus>>>>

  /**
   * Construct and simulate a create_circle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Create a new circle and return its id.
   * 
   * `members` is the turn order: members[0] receives the first pot.
   * `turn_fee_bps[i]` is the fee charged on the pot paid out in round i.
   */
  create_circle: ({organizer, token, contribution, members, round_secs, grace_secs, turn_fee_bps}: {organizer: string, token: string, contribution: i128, members: Array<string>, round_secs: u64, grace_secs: u64, turn_fee_bps: Array<u32>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u32>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAABQAAAAAAAAAAAAAABExlZnQAAAABAAAABGxlZnQAAAADAAAAAAAAAAljaXJjbGVfaWQAAAAAAAAEAAAAAQAAAAAAAAAGbWVtYmVyAAAAAAATAAAAAQAAAAAAAAAGcmVmdW5kAAAAAAALAAAAAAAAAAI=",
        "AAAABAAAAEpFdmVyeSB3YXkgYSBjYWxsIGNhbiBiZSByZWplY3RlZC4gVGhlIG51bWJlciBpcyB3aGF0IGNsaWVudHMgc2VlIG9uLWNoYWluLgAAAAAAAAAAAAVFcnJvcgAAAAAAAA8AAAAeTm8gY2lyY2xlIGV4aXN0cyB3aXRoIHRoYXQgaWQuAAAAAAAOQ2lyY2xlTm90Rm91bmQAAAAAAAEAAAAvTWVtYmVyIGxpc3QgbXVzdCBoYXZlIGJldHdlZW4gMiBhbmQgMjAgZW50cmllcy4AAAAAEkludmFsaWRNZW1iZXJDb3VudAAAAAAAAgAAADJUaGUgc2FtZSBhZGRyZXNzIGFwcGVhcnMgdHdpY2UgaW4gdGhlIG1lbWJlciBsaXN0LgAAAAAAD0R1cGxpY2F0ZU1lbWJlcgAAAAADAAAAJ0NvbnRyaWJ1dGlvbiBtdXN0IGJlIGdyZWF0ZXIgdGhhbiB6ZXJvLgAAAAATSW52YWxpZENvbnRyaWJ1dGlvbgAAAAAEAAAAJXJvdW5kX3NlY3MgbXVzdCBiZSBncmVhdGVyIHRoYW4gemVyby4AAAAAAAAQSW52YWxpZFJvdW5kU2VjcwAAAAUAAAA0dHVybl9mZWVfYnBzIG11c3QgaGF2ZSBleGFjdGx5IG9uZSBlbnRyeSBwZXIgbWVtYmVyLgAAABVGZWVMaXN0TGVuZ3RoTWlzbWF0Y2gAAAAAAAAGAAAAI0EgdHVybiBmZWUgaXMgYWJvdmUgMjAwMCBicHMgKDIwJSkuAAAAAApGZWVUb29IaWdoAAAAAAAHAAAANVRoZSBhZGRyZXNzIGlzIG5vdCBsaXN0ZWQgYXMgYSBtZW1iZXIgb2YgdGhpcyBjaXJjbGUuAAAAAAAACU5vdE1lbWJlcgAAAAAAAAgAAAAeVGhlIG1lbWJlciBoYXMgYWxyZWFkeSBqb2luZWQuAAAAAAANQWxyZWFkeUpvaW5lZAAAAAAAAAkAAAA4VGhlIG1lbWJlciBoYXMgbm90IGpvaW5lZCwgc28gdGhlcmUgaXMgbm90aGluZyB0byBsZWF2ZS4AAAAJTm90Sm9pbmVkAAAAAAAACgAAAD9UaGlzIGFjdGlvbiBpcyBvbmx5IHBvc3NpYmxlIHdoaWxlIHRoZSBjaXJjbGUgaXMgc3RpbGwgZm9ybWluZy4AAAAACk5vdEZvcm1pbmcAAAAAAAsAAAA4VGhpcyBhY3Rpb24gaXMgb25seSBwb3NzaWJsZSB3aGlsZSB0aGUgY2lyY2xlIGlzIGFjdGl2ZS4AAAAJTm90QWN0aXZlAAAAAAAADAAAACdUaGUgbWVtYmVyIGhhcyBhbHJlYWR5IHBhaWQgdGhpcyByb3VuZC4AAAAAC0FscmVhZHlQYWlkAAAAAA0AAABDU29tZW9uZSBoYXNuJ3QgcGFpZCBhbmQgdGhlIHJvdW5kICsgZ3JhY2UgcGVyaW9kIGhhcyBub3QgZW5kZWQgeWV0LgAAAAAIVG9vRWFybHkAAAAOAAAASkFuIGFyaXRobWV0aWMgcmVzdWx0IHdhcyB0b28gbGFyZ2UgKHNob3VsZCBuZXZlciBoYXBwZW4gd2l0aCBzYW5lIGlucHV0cykuAAAAAAAIT3ZlcmZsb3cAAAAP",
        "AAAAAQAAAC9UaGUgY29uZmlndXJhdGlvbiBhbmQgbGl2ZSBzdGF0ZSBvZiBvbmUgY2lyY2xlLgAAAAAAAAAABkNpcmNsZQAAAAAADQAAAIhUaGUgY2lyY2xlJ3Mgb3duIHJlY29yZCBvZiBob3cgbWFueSB0b2tlbnMgdGhlIGNvbnRyYWN0IGhvbGRzIGZvciBpdC4KQWx3YXlzIGVxdWFscyBwb29sICsgYWxsIGRlcG9zaXRzICsgY29udHJpYnV0aW9ucyBwYWlkIHRoaXMgcm91bmQuAAAAB2JhbGFuY2UAAAAACwAAADVBbW91bnQgZWFjaCBtZW1iZXIgcGF5cyBwZXIgcm91bmQgKGFuZCBhcyBhIGRlcG9zaXQpLgAAAAAAAAxjb250cmlidXRpb24AAAALAAAAR0V4dHJhIHNlY29uZHMgYWZ0ZXIgYSByb3VuZCBlbmRzIGJlZm9yZSBtaXNzZWQgcGF5bWVudHMgY2FuIGJlIGNvdmVyZWQuAAAAAApncmFjZV9zZWNzAAAAAAAGAAAAJEhvdyBtYW55IG1lbWJlcnMgaGF2ZSBqb2luZWQgc28gZmFyLgAAAAxqb2luZWRfY291bnQAAAAEAAAAQU1lbWJlcnMgaW4gdHVybiBvcmRlcjogbWVtYmVyc1swXSByZWNlaXZlcyBpbiByb3VuZCAwLCBhbmQgc28gb24uAAAAAAAAB21lbWJlcnMAAAAD6gAAB9AAAAALTWVtYmVyU3RhdGUAAAAAQ1dobyBjcmVhdGVkIHRoZSBjaXJjbGUuIFN0b3JlZCBmb3IgaW5mb3JtYXRpb24gb25seTsgaGFzIG5vIHBvd2Vycy4AAAAACW9yZ2FuaXplcgAAAAAAABMAAAA2VGhlIHByb3RlY3Rpb24gcG9vbDogZmVlcywgcGx1cyBhbnkgZGVidCByZXBhaWQgdG8gaXQuAAAAAAAEcG9vbAAAAAsAAABBVGhlIGN1cnJlbnQgcm91bmQgKDAtYmFzZWQpLiBFcXVhbHMgdGhlIG51bWJlciBvZiByb3VuZHMgc2V0dGxlZC4AAAAAAAAFcm91bmQAAAAAAAAEAAAAH0xlbmd0aCBvZiBvbmUgcm91bmQgaW4gc2Vjb25kcy4AAAAACnJvdW5kX3NlY3MAAAAAAAYAAAAwTGVkZ2VyIHRpbWVzdGFtcCB3aGVuIHRoZSBjdXJyZW50IHJvdW5kIHN0YXJ0ZWQuAAAAC3JvdW5kX3N0YXJ0AAAAAAYAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAZTdGF0dXMAAAAAAERUaGUgdG9rZW4gZXZlcnlvbmUgcGF5cyBpbiAoZS5nLiBhIFN0ZWxsYXIgQXNzZXQgQ29udHJhY3QgZm9yIFVTREMpLgAAAAV0b2tlbgAAAAAAABMAAABDRmVlIGluIGJhc2lzIHBvaW50cyB0YWtlbiBmcm9tIHRoZSBwb3Qgb24gZWFjaCB0dXJuLCBieSB0dXJuIGluZGV4LgAAAAAMdHVybl9mZWVfYnBzAAAD6gAAAAQ=",
        "AAAAAgAAABpUaGUgbGlmZWN5Y2xlIG9mIGEgY2lyY2xlLgAAAAAAAAAAAAZTdGF0dXMAAAAAAAQAAAAAAAAAPFdhaXRpbmcgZm9yIGV2ZXJ5IGxpc3RlZCBtZW1iZXIgdG8gam9pbiAocGF5IHRoZWlyIGRlcG9zaXQpLgAAAAdGb3JtaW5nAAAAAAAAAAATUm91bmRzIGFyZSBydW5uaW5nLgAAAAAGQWN0aXZlAAAAAAAAAAAAOUV2ZXJ5IG1lbWJlciBoYWQgdGhlaXIgdHVybjsgYWxsIG1vbmV5IGhhcyBiZWVuIHBhaWQgb3V0LgAAAAAAAAlDb21wbGV0ZWQAAAAAAAAAAAAARkEgbWlzc2VkIHBheW1lbnQgY291bGQgbm90IGJlIGNvdmVyZWQ7IHJlbWFpbmluZyBtb25leSB3YXMgc2hhcmVkIG91dC4AAAAAAAlXb3VuZERvd24AAAA=",
        "AAAABQAAAAAAAAAAAAAABkpvaW5lZAAAAAAAAQAAAAZqb2luZWQAAAAAAAQAAAAAAAAACWNpcmNsZV9pZAAAAAAAAAQAAAABAAAAAAAAAAZtZW1iZXIAAAAAABMAAAABAAAAAAAAAAdkZXBvc2l0AAAAAAsAAAAAAAAAKVRydWUgaWYgdGhpcyBqb2luIG1hZGUgdGhlIGNpcmNsZSBBY3RpdmUuAAAAAAAADWNpcmNsZV9hY3RpdmUAAAAAAAABAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAB1NldHRsZWQAAAAAAQAAAAdzZXR0bGVkAAAAAAcAAAAAAAAACWNpcmNsZV9pZAAAAAAAAAQAAAABAAAAAAAAAAVyb3VuZAAAAAAAAAQAAAAAAAAAAAAAAAlyZWNpcGllbnQAAAAAAAATAAAAAAAAACZUb2tlbnMgYWN0dWFsbHkgc2VudCB0byB0aGUgcmVjaXBpZW50LgAAAAAABnBheW91dAAAAAAACwAAAAAAAAAhRmVlIGFkZGVkIHRvIHRoZSBwcm90ZWN0aW9uIHBvb2wuAAAAAAAAA2ZlZQAAAAALAAAAAAAAADhQYXJ0IG9mIHRoZSBwb3QgdXNlZCB0byByZXBheSB0aGUgcmVjaXBpZW50J3MgcG9vbCBkZWJ0LgAAAAtkZWJ0X3JlcGFpZAAAAAALAAAAAAAAADxQYXJ0IG9mIHRoZSBwb3QgdXNlZCB0byB0b3AgdGhlIHJlY2lwaWVudCdzIGRlcG9zaXQgYmFjayB1cC4AAAAQZGVwb3NpdF9yZWZpbGxlZAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAExPbmUgcGVyIG1lbWJlciB3aXRoIGEgbm9uLXplcm8gYW1vdW50IHdoZW4gYSBjaXJjbGUgY29tcGxldGVzIG9yIHdpbmRzIGRvd24uAAAAAAAAAAhSZWZ1bmRlZAAAAAEAAAAIcmVmdW5kZWQAAAADAAAAAAAAAAljaXJjbGVfaWQAAAAAAAAEAAAAAQAAAAAAAAAGbWVtYmVyAAAAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACUNvbXBsZXRlZAAAAAAAAAEAAAAJY29tcGxldGVkAAAAAAAAAgAAAAAAAAAJY2lyY2xlX2lkAAAAAAAABAAAAAEAAAA2UHJvdGVjdGlvbiBwb29sIHNoYXJlZCBhbW9uZyBtZW1iZXJzIHdobyBuZXZlciBtaXNzZWQuAAAAAAALcG9vbF9zaGFyZWQAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACVdvdW5kRG93bgAAAAAAAAEAAAAKd291bmRfZG93bgAAAAAAAwAAAAAAAAAJY2lyY2xlX2lkAAAAAAAABAAAAAEAAAAkVGhlIHJvdW5kIHRoYXQgY291bGQgbm90IGJlIGNvdmVyZWQuAAAABXJvdW5kAAAAAAAABAAAAAAAAAAjVG90YWwgdG9rZW5zIHNoYXJlZCBvdXQgdG8gbWVtYmVycy4AAAAAC2Rpc3RyaWJ1dGVkAAAAAAsAAAAAAAAAAg==",
        "AAAAAQAAAD5FdmVyeXRoaW5nIHRoZSBjb250cmFjdCB0cmFja3MgYWJvdXQgb25lIG1lbWJlciBvZiBvbmUgY2lyY2xlLgAAAAAAAAAAAAtNZW1iZXJTdGF0ZQAAAAAJAAAAAAAAAARhZGRyAAAAEwAAADpXaGF0IGlzIGxlZnQgb2YgdGhlaXIgZGVwb3NpdC4gU3RhcnRzIGF0IG9uZSBjb250cmlidXRpb24uAAAAAAAHZGVwb3NpdAAAAAALAAAALEhhcyB0aGlzIG1lbWJlciBqb2luZWQgKHBhaWQgdGhlaXIgZGVwb3NpdCk/AAAABmpvaW5lZAAAAAAAAQAAACNIb3cgbWFueSByb3VuZHMgdGhleSBmYWlsZWQgdG8gcGF5LgAAAAAMbWlzc2VkX2NvdW50AAAABAAAAHVIYXMgdGhpcyBtZW1iZXIncyBjb250cmlidXRpb24gZm9yIHRoZSBjdXJyZW50IHJvdW5kIGJlZW4gcGFpZD8KKEFsc28gc2V0IHdoZW4gYSBtaXNzZWQgcGF5bWVudCBpcyBjb3ZlcmVkIGZvciB0aGVtLikAAAAAAAAPcGFpZF90aGlzX3JvdW5kAAAAAAEAAABLSG93IG11Y2ggdGhlIHByb3RlY3Rpb24gcG9vbCBjb3ZlcmVkIGZvciB0aGVtIHRoYXQgdGhleSBoYXZlbid0IHJlcGFpZCB5ZXQuAAAAAAlwb29sX2RlYnQAAAAAAAALAAAAM0hhcyB0aGlzIG1lbWJlciBoYWQgdGhlaXIgdHVybiAocmVjZWl2ZWQgYSBwYXlvdXQpPwAAAAAIcmVjZWl2ZWQAAAABAAAAOVRva2VucyB0aGV5IGFjdHVhbGx5IHNlbnQgaW46IGRlcG9zaXQgcGx1cyBjb250cmlidXRpb25zLgAAAAAAAA10b3RhbF9wYWlkX2luAAAAAAAACwAAAERUb2tlbnMgdGhlIGNvbnRyYWN0IGFjdHVhbGx5IHNlbnQgdGhlbTogcGF5b3V0LCByZWZ1bmRzLCBwb29sIHNoYXJlLgAAAA50b3RhbF9yZWNlaXZlZAAAAAAACw==",
        "AAAABQAAAAAAAAAAAAAAC0NvbnRyaWJ1dGVkAAAAAAEAAAALY29udHJpYnV0ZWQAAAAABAAAAAAAAAAJY2lyY2xlX2lkAAAAAAAABAAAAAEAAAAAAAAABm1lbWJlcgAAAAAAEwAAAAEAAAAAAAAABXJvdW5kAAAAAAAABAAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADUNpcmNsZUNyZWF0ZWQAAAAAAAABAAAADmNpcmNsZV9jcmVhdGVkAAAAAAAFAAAAAAAAAAljaXJjbGVfaWQAAAAAAAAEAAAAAQAAAAAAAAAJb3JnYW5pemVyAAAAAAAAEwAAAAAAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAAAAAADGNvbnRyaWJ1dGlvbgAAAAsAAAAAAAAAAAAAAAxtZW1iZXJfY291bnQAAAAEAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAEFNob3J0ZmFsbENvdmVyZWQAAAABAAAAEXNob3J0ZmFsbF9jb3ZlcmVkAAAAAAAABQAAAAAAAAAJY2lyY2xlX2lkAAAAAAAABAAAAAEAAAAAAAAABm1lbWJlcgAAAAAAEwAAAAEAAAAAAAAABXJvdW5kAAAAAAAABAAAAAAAAAAAAAAADGZyb21fZGVwb3NpdAAAAAsAAAAAAAAAAAAAAAlmcm9tX3Bvb2wAAAAAAAALAAAAAAAAAAI=",
        "AAAAAQAAABpPbmUgcm93IG9mIGByb3VuZF9zdGF0dXNgLgAAAAAAAAAAABFNZW1iZXJSb3VuZFN0YXR1cwAAAAAAAAQAAAAAAAAABm1lbWJlcgAAAAAAEwAAACFIYXZlIHRoZXkgcGFpZCB0aGUgY3VycmVudCByb3VuZD8AAAAAAAAEcGFpZAAAAAEAAAAoSGF2ZSB0aGV5IGFscmVhZHkgcmVjZWl2ZWQgdGhlaXIgcGF5b3V0PwAAAAhyZWNlaXZlZAAAAAEAAAA7VGhpcyBtZW1iZXIncyB0dXJuIGluZGV4ICh0aGUgcm91bmQgaW4gd2hpY2ggdGhleSByZWNlaXZlKS4AAAAABHR1cm4AAAAE",
        "AAAAAAAAALRKb2luIGEgY2lyY2xlIGJ5IHBheWluZyBhIGRlcG9zaXQgb2Ygb25lIGNvbnRyaWJ1dGlvbi4KSm9pbmluZyBtZWFucyBhZ3JlZWluZyB0byB5b3VyIHR1cm4gcG9zaXRpb24gYW5kIGl0cyBmZWUuCldoZW4gdGhlIGxhc3QgbWVtYmVyIGpvaW5zLCB0aGUgY2lyY2xlIHN0YXJ0cyAocm91bmQgMCBiZWdpbnMgbm93KS4AAAAEam9pbgAAAAIAAAAAAAAACWNpcmNsZV9pZAAAAAAAAAQAAAAAAAAABm1lbWJlcgAAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAItMZWF2ZSBhIGNpcmNsZSB0aGF0IGhhc24ndCBzdGFydGVkIHlldCBhbmQgZ2V0IHRoZSBmdWxsIGRlcG9zaXQgYmFjay4KVGhpcyBzdG9wcyBkZXBvc2l0cyBmcm9tIGJlaW5nIGxvY2tlZCBmb3JldmVyIGlmIHNvbWVvbmUgbmV2ZXIgam9pbnMuAAAAAAVsZWF2ZQAAAAAAAAIAAAAAAAAACWNpcmNsZV9pZAAAAAAAAAQAAAAAAAAABm1lbWJlcgAAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAiNDbG9zZSB0aGUgY3VycmVudCByb3VuZCBhbmQgcGF5IHRoZSBwb3QgdG8gdGhpcyByb3VuZCdzIHJlY2lwaWVudC4KCkFueW9uZSBjYW4gY2FsbCB0aGlzIChubyBhdXRob3JpemF0aW9uIG5lZWRlZCkuIEl0IGlzIGFsbG93ZWQ6CiogaW1tZWRpYXRlbHksIGlmIGV2ZXJ5IG1lbWJlciBoYXMgcGFpZCB0aGlzIHJvdW5kLCBvcgoqIG9uY2UgYHJvdW5kX3N0YXJ0ICsgcm91bmRfc2VjcyArIGdyYWNlX3NlY3NgIGhhcyBwYXNzZWQuCgpTdGVwczoKMS4gQ292ZXIgZWFjaCBtaXNzZWQgcGF5bWVudCBmcm9tIHRoZSBtZW1iZXIncyBvd24gZGVwb3NpdCwgdGhlbiBmcm9tCnRoZSBwcm90ZWN0aW9uIHBvb2wuIElmIHRoYXQgaXMgbm90IHBvc3NpYmxlLCB3aW5kIHRoZSBjaXJjbGUgZG93bi4KMi4gVGFrZSB0aGUgdHVybiBmZWUgaW50byB0aGUgcG9vbCwgc2V0dGxlIHRoZSByZWNpcGllbnQncyBkZWJ0cywKYW5kIHBheSB0aGVtIHRoZSByZXN0LgozLiBNb3ZlIHRvIHRoZSBuZXh0IHJvdW5kLCBvciBmaW5pc2ggdGhlIGNpcmNsZSBhZnRlciB0aGUgbGFzdCBvbmUuAAAAAAZzZXR0bGUAAAAAAAEAAAAAAAAACWNpcmNsZV9pZAAAAAAAAAQAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAEJQYXkgdGhpcyByb3VuZCdzIGNvbnRyaWJ1dGlvbi4gRWFjaCBtZW1iZXIgY2FuIHBheSBvbmNlIHBlciByb3VuZC4AAAAAAApjb250cmlidXRlAAAAAAACAAAAAAAAAAljaXJjbGVfaWQAAAAAAAAEAAAAAAAAAAZtZW1iZXIAAAAAABMAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAC1UaGUgZnVsbCBjb25maWd1cmF0aW9uIGFuZCBzdGF0ZSBvZiBhIGNpcmNsZS4AAAAAAAAKZ2V0X2NpcmNsZQAAAAAAAQAAAAAAAAAJY2lyY2xlX2lkAAAAAAAABAAAAAEAAAPpAAAH0AAAAAZDaXJjbGUAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAS5Ib3cgd2VsbCB0aGUgbWVtYmVycyBzdGlsbCB3YWl0aW5nIGZvciB0aGVpciB0dXJuIGFyZSBwcm90ZWN0ZWQsCmluIGJhc2lzIHBvaW50cyAoMTAwMDAgPSBmdWxseSBjb3ZlcmVkKS4KClRoZSByaXNrIGlzIHRoYXQgbWVtYmVycyB3aG8gYWxyZWFkeSByZWNlaXZlZCBzdG9wIHBheWluZy4KKiBwcm90ZWN0aW9uICA9IHJlbWFpbmluZyBkZXBvc2l0cyBvZiB0aG9zZSB3aG8gcmVjZWl2ZWQgKyB0aGUgcG9vbAoqIG91dHN0YW5kaW5nID0gKG51bWJlciB3aG8gcmVjZWl2ZWQpICogY29udHJpYnV0aW9uICogKHJvdW5kcyBsZWZ0KQAAAAAADGNvdmVyYWdlX2JwcwAAAAEAAAAAAAAACWNpcmNsZV9pZAAAAAAAAAQAAAABAAAD6QAAAAQAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAGdGb3IgZWFjaCBtZW1iZXI6IHRoZWlyIHR1cm4sIHdoZXRoZXIgdGhleSBwYWlkIHRoaXMgcm91bmQsIGFuZCB3aGV0aGVyCnRoZXkgaGF2ZSByZWNlaXZlZCB0aGVpciBwYXlvdXQuAAAAAAxyb3VuZF9zdGF0dXMAAAABAAAAAAAAAAljaXJjbGVfaWQAAAAAAAAEAAAAAQAAA+kAAAPqAAAH0AAAABFNZW1iZXJSb3VuZFN0YXR1cwAAAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAKxDcmVhdGUgYSBuZXcgY2lyY2xlIGFuZCByZXR1cm4gaXRzIGlkLgoKYG1lbWJlcnNgIGlzIHRoZSB0dXJuIG9yZGVyOiBtZW1iZXJzWzBdIHJlY2VpdmVzIHRoZSBmaXJzdCBwb3QuCmB0dXJuX2ZlZV9icHNbaV1gIGlzIHRoZSBmZWUgY2hhcmdlZCBvbiB0aGUgcG90IHBhaWQgb3V0IGluIHJvdW5kIGkuAAAADWNyZWF0ZV9jaXJjbGUAAAAAAAAHAAAAAAAAAAlvcmdhbml6ZXIAAAAAAAATAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAADGNvbnRyaWJ1dGlvbgAAAAsAAAAAAAAAB21lbWJlcnMAAAAD6gAAABMAAAAAAAAACnJvdW5kX3NlY3MAAAAAAAYAAAAAAAAACmdyYWNlX3NlY3MAAAAAAAYAAAAAAAAADHR1cm5fZmVlX2JwcwAAA+oAAAAEAAAAAQAAA+kAAAAEAAAH0AAAAAVFcnJvcgAAAA==" ]),
      options
    )
  }
  public readonly fromJSON = {
    join: this.txFromJSON<Result<void>>,
        leave: this.txFromJSON<Result<void>>,
        settle: this.txFromJSON<Result<void>>,
        contribute: this.txFromJSON<Result<void>>,
        get_circle: this.txFromJSON<Result<Circle>>,
        coverage_bps: this.txFromJSON<Result<u32>>,
        round_status: this.txFromJSON<Result<Array<MemberRoundStatus>>>,
        create_circle: this.txFromJSON<Result<u32>>
  }
}