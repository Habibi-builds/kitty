/**
 * The one place where network and contract addresses live.
 * Values mirror deployments/testnet.json at the repository root.
 * Every other file imports from here; never paste these IDs elsewhere.
 */
export const config = {
  network: "testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  /** Horizon: account balances, trustlines and payment history. */
  horizonUrl: "https://horizon-testnet.stellar.org",
  /** Testnet-only service that gives new accounts free test XLM. */
  friendbotUrl: "https://friendbot.stellar.org",
  /** Public block explorer, used for "view transaction" links. */
  explorerUrl: "https://stellar.expert/explorer/testnet",
  /** The Kitty savings-circle contract. */
  kittyContractId: "CDPOGLBDIDK3PV4EZEBGIWGXQZSW6X2OD6MYQJT4N7CX6MYFNGW2PPLS",
  /** The KUSD test token (Stellar Asset Contract). */
  token: {
    contractId: "CDB27UUHREM3U32BUGZ3SNLNZO2MPHTORUEFUORL4Y6AIXZGD3GEPE6A",
    code: "KUSD",
    /** The account that issues KUSD (public address only; its secret lives in .env.local). */
    issuer: "GBYCP3AQTOYYCUBAOGZMYDHQ32DOLUCP5XUOOOWM55S4JKUHONDSYLBT",
    decimals: 7,
  },
  /** The test-money faucet: how much one request gives, and how often. */
  faucet: { amount: 1_000, everyMs: 60 * 60 * 1000 },
  /** How often the circle page re-reads the chain. */
  pollMs: 10_000,
  /** Circle shown by default (the on-chain demo). */
  demoCircleId: 2,
} as const;
