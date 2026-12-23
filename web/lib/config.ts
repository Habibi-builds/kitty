/**
 * The one place where network and contract addresses live.
 * Values mirror deployments/testnet.json at the repository root.
 * Every other file imports from here; never paste these IDs elsewhere.
 */
export const config = {
  network: "testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  /** The Kitty savings-circle contract. */
  kittyContractId: "CDPOGLBDIDK3PV4EZEBGIWGXQZSW6X2OD6MYQJT4N7CX6MYFNGW2PPLS",
  /** The KUSD test token (Stellar Asset Contract). */
  token: {
    contractId: "CDB27UUHREM3U32BUGZ3SNLNZO2MPHTORUEFUORL4Y6AIXZGD3GEPE6A",
    code: "KUSD",
    decimals: 7,
  },
  /** How often the circle page re-reads the chain. */
  pollMs: 10_000,
  /** Circle shown by default (the on-chain demo). */
  demoCircleId: 2,
} as const;
