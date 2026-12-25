/**
 * Reading circles from the chain.
 *
 * A circle is one persistent storage entry in the Kitty contract, under the
 * key Circle(id). So a refresh is a single getLedgerEntries call: no
 * transaction to build, no simulation, and coverage is worked out locally
 * (see coverageBps in ./kitty.ts).
 *
 * This file loads the Stellar SDK. Pages import it with `await import(...)`
 * so the SDK stays out of the first page load.
 */
import { Client, type Circle } from "@kitty/client";
import { Address, rpc, xdr } from "@stellar/stellar-sdk";
import { config } from "./config";
import { CircleReadError, toView, type CircleView } from "./kitty";

let client: Client | null = null;
function getClient(): Client {
  client ??= new Client({
    contractId: config.kittyContractId,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
  return client;
}

let server: rpc.Server | null = null;
export function rpcServer(): rpc.Server {
  server ??= new rpc.Server(config.rpcUrl);
  return server;
}

/** The storage key the contract uses for one circle: DataKey::Circle(id). */
function circleKey(id: number): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Circle"), xdr.ScVal.scvU32(id)]);
}

/** The contract's Circle type, for decoding stored values. */
const CIRCLE_TYPE = xdr.ScSpecTypeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: "Circle" }));

function decodeCircle(val: xdr.ScVal): Circle {
  return getClient().spec.scValToNative<Circle>(val, CIRCLE_TYPE);
}

/** Read one circle. Throws CircleReadError. */
export async function readCircle(id: number): Promise<CircleView> {
  let entry: rpc.Api.LedgerEntryResult;
  try {
    entry = await rpcServer().getContractData(config.kittyContractId, circleKey(id), rpc.Durability.Persistent);
  } catch (e) {
    // No live entry: either there's no such circle, or the network failed,
    // or the entry was archived. A simulation tells these apart.
    return readBySimulation(id, e);
  }
  try {
    if (entry.val.type !== "contractData") throw new Error("not a contract data entry");
    const val = entry.val.contractData.val;
    return toView(id, decodeCircle(val), entry.lastModifiedLedgerSeq ?? 0);
  } catch (e) {
    throw new CircleReadError("network", e instanceof Error ? e.message : String(e));
  }
}

/**
 * Read many circles in one request (the bot's tick). Circles with no live
 * entry are simply left out of the result. Throws CircleReadError("network").
 */
export async function readCircles(ids: number[]): Promise<Map<number, CircleView>> {
  const out = new Map<number, CircleView>();
  const unique = [...new Set(ids)];
  const contract = new Address(config.kittyContractId).toScAddress();
  // getLedgerEntries takes at most 200 keys per call.
  for (let i = 0; i < unique.length; i += 200) {
    const batch = unique.slice(i, i + 200);
    const byKey = new Map(batch.map((id) => [circleKey(id).toXdr("base64"), id]));
    const keys = batch.map((id) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({ contract, key: circleKey(id), durability: xdr.ContractDataDurability.persistent }),
      ),
    );
    let res: rpc.Api.GetLedgerEntriesResponse;
    try {
      res = await rpcServer().getLedgerEntries(...keys);
    } catch (e) {
      throw new CircleReadError("network", e instanceof Error ? e.message : String(e));
    }
    for (const entry of res.entries) {
      if (entry.val.type !== "contractData") continue;
      const data = entry.val.contractData;
      const id = byKey.get(data.key.toXdr("base64"));
      if (id === undefined) continue;
      try {
        out.set(id, toView(id, decodeCircle(data.val), entry.lastModifiedLedgerSeq ?? 0));
      } catch {
        /* an entry that doesn't decode is skipped, not fatal for the others */
      }
    }
  }
  return out;
}

/** The slower way in: simulate get_circle. Used only when the direct read finds nothing. */
async function readBySimulation(id: number, first: unknown): Promise<CircleView> {
  let tx;
  try {
    tx = await getClient().get_circle({ circle_id: id });
  } catch (e) {
    // A contract error during simulation surfaces as a thrown error whose
    // message carries "Error(Contract, #1)" for CircleNotFound.
    const msg = e instanceof Error ? e.message : String(e);
    if (/Error\(Contract, #1\)/.test(msg)) throw new CircleReadError("not-found", `Circle ${id} does not exist`);
    throw new CircleReadError("network", `${String(first)} / ${msg}`);
  }
  const result = tx.result;
  if (result.isErr()) throw new CircleReadError("not-found", `Circle ${id} does not exist`);
  return toView(id, result.unwrap(), 0);
}

/**
 * The circle's new state, straight from a confirmed transaction.
 *
 * Every write to a circle saves the whole Circle entry, and the transaction's
 * result lists the entries it changed. Reading it from there lets the page
 * show the outcome the moment the transaction confirms, without another read.
 * Returns null if the entry isn't in the result (nothing is lost: the page
 * re-reads straight after).
 */
export function circleFromMeta(meta: xdr.TransactionMeta | undefined, id: number, ledger: number): CircleView | null {
  return circleEntryInMeta(meta, id, ledger, false);
}

/**
 * The circle a transaction CREATED (its Circle(id) entry is new in this
 * transaction), or null. Proves that this transaction is the one that made
 * circle `id` in the Kitty contract.
 */
export function circleCreatedInMeta(meta: xdr.TransactionMeta | undefined, id: number, ledger: number): CircleView | null {
  return circleEntryInMeta(meta, id, ledger, true);
}

function circleEntryInMeta(meta: xdr.TransactionMeta | undefined, id: number, ledger: number, createdOnly: boolean): CircleView | null {
  if (!meta) return null;
  try {
    const ops =
      meta.type === "v4" ? meta.v4.operations : meta.type === "v3" ? meta.v3.operations : meta.type === "v2" ? meta.v2.operations : [];
    const wantKey = circleKey(id).toXdr("base64");
    for (const op of ops) {
      for (const change of op.changes) {
        const entry =
          change.type === "ledgerEntryCreated"
            ? change.created
            : change.type === "ledgerEntryUpdated" && !createdOnly
              ? change.updated
              : null;
        if (!entry || entry.data.type !== "contractData") continue;
        const data = entry.data.contractData;
        if (data.contract.type !== "scAddressTypeContract") continue;
        if (contractIdOf(data.contract) !== config.kittyContractId) continue;
        if (data.key.toXdr("base64") !== wantKey) continue;
        return toView(id, decodeCircle(data.val), ledger);
      }
    }
  } catch {
    /* an unexpected shape: fall back to the re-read */
  }
  return null;
}

function contractIdOf(addr: xdr.ScAddress): string | null {
  try {
    return Address.fromScAddress(addr).toString();
  } catch {
    return null;
  }
}
