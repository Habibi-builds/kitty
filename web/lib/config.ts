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
  /**
   * "Try a 3-minute circle": the visitor plus two helper members run by the
   * server. Public addresses only; their secret keys live in .env.local.
   */
  try: {
    organizer: "GDTPJQW3NGFBIS2BFCMAIB5Y36QZUBT4TTFLDGUBE34WZSNF2BPM3LZC",
    helperA: "GDYXFFLGXNQOH6GOB6PT2XNIL3CZELN7V3XEJXFT6XS7XABBGFLIS2SW",
    helperB: "GDIYRJQCJ4TTCYRWYPBZMCPN3YWOWH2DMJFL3Z7A5ODDXXPIY472XTHB",
    /** 100 KUSD in the token's smallest unit. */
    contribution: BigInt(100) * BigInt(10) ** BigInt(7),
    feesBps: [400, 200, 0],
    roundSecs: 60,
    graceSecs: 30,
    /** The visitor needs a deposit plus round 1 before their pot arrives. */
    visitorNeedsKusd: 200,
    /** One try circle per wallet per 10 minutes. */
    perAddressSecs: 10 * 60,
    /** At most this many unfinished try circles from the last hour at once. */
    maxOpen: 5,
    /** At most this many new try circles per hour, across everyone. */
    maxPerHour: 30,
    /** Helpers leave a circle nobody joined within 15 minutes, getting their deposits back. */
    staleFormingSecs: 15 * 60,
    /** Helpers get topped up from the issuer when they fall below this (KUSD). */
    helperMinKusd: 1_000,
    helperTopUpKusd: 5_000,
  },
  /** The public website, for links the bot sends. */
  siteUrl: "https://kitty-nine-amber.vercel.app",
  /**
   * The Telegram bot. It pays out rounds that are ready (anyone may) from its
   * own account, which holds testnet XLM for fees only; its secret lives in
   * .env.local / Vercel env vars as KITTY_BOT_SECRET.
   */
  bot: {
    telegramUsername: "usekittybot",
    address: "GCCTQDNGGFCT2W7OCVTYMXFNFNSNJY27M7NYTWLGBK43YAKSJPICBRJ4",
  },
  /** How often the circle page re-reads the chain. */
  pollMs: 10_000,
  /** Circle shown by default (the on-chain demo). */
  demoCircleId: 2,
} as const;
