# Kitty

**A rotating savings circle where a Soroban contract replaces the human collector.**

Live on Stellar testnet: **https://kitty-nine-amber.vercel.app**

Millions of people save in rotating circles (ajo, susu, tanda, chit fund): everyone pays a fixed amount each round, and each round one member takes the whole pot. They work on trust in a collector, and they break when someone takes their pot early and stops paying. Kitty keeps the circle and removes the collector: no one holds the money, including the organizer, and a missed payment is covered by rules everyone can see.

## Try it in 3 minutes

1. Open **[/try](https://kitty-nine-amber.vercel.app/try)** and connect a Stellar wallet set to **Testnet** (Varial/Freighter, xBull, Albedo, Lobstr and others).
2. Tap **Get test money**: it creates your testnet account if needed, adds a KUSD trustline and sends test KUSD.
3. Start a 3-minute circle with two helper members. Choose whether a helper skips a payment, then watch the deposit and protection pool cover it.

Or:

- **[Start your own circle](https://kitty-nine-amber.vercel.app/new)**: pick members in turn order (with optional names), the amount, the round length and the fees, then sign once.
- **[Watch a real circle](https://kitty-nine-amber.vercel.app/circle/2)**: circle #2 closed early when a member stopped paying. See where every coin went.
- **Telegram:** add [@usekittybot](https://t.me/usekittybot) to a group and send `/link <circle number>` to get round updates, reminders and payouts.

## How the money is protected

| Rule | What it does |
|---|---|
| **Deposit** | Every member locks one contribution when joining. It comes back at the end. |
| **Fair Turns fee** | Early turns pay a small fee (for example 2% on turn 1, falling to 0% on the last turn), because getting the pot early is like a loan from the others. Fees go into the circle's protection pool, never to anyone. Capped at 20%. |
| **Missed payment** | Covered from the member's own deposit first, then from the pool. The member owes that back from their own pot. |
| **Wind-down** | If a miss can't be covered, the circle closes early and shares out what it holds by rule. Members who never missed are repaid first, so the loss doesn't land on whoever's turn came last. |
| **No admin** | There is no withdraw or admin function. The organizer only creates the circle; they can't touch the money, change the rules or remove anyone. Anyone can end a round once everyone has paid or the deadline (plus a grace period) has passed. |

The site shows **coverage**: how much of the risk from members already paid out is protected by deposits and the pool.

## What's in the repo

```
contracts/kitty/     Soroban contract (Rust): circles, deposits, pool, settle, wind-down
                     src/lib.rs (commented for readers new to Rust), src/test.rs (16 tests)
web/                 Next.js 16 app on Vercel: circle page, /try, /new, faucet, Telegram bot
web/lib/bot/         Telegram bot: webhook, change detection, reminders, auto pay-out
supabase/migrations/ Bot state, member names, pg_cron schedule (tick every 30 s)
deployments/         testnet.json: contract, token and test account addresses
DESIGN.md            Design system used by the site
```

### Contract

| | |
|---|---|
| Kitty contract | [`CDPOGLBDIDK3PV4EZEBGIWGXQZSW6X2OD6MYQJT4N7CX6MYFNGW2PPLS`](https://stellar.expert/explorer/testnet/contract/CDPOGLBDIDK3PV4EZEBGIWGXQZSW6X2OD6MYQJT4N7CX6MYFNGW2PPLS) |
| KUSD test token (SAC, 7 decimals) | [`CDB27UUHREM3U32BUGZ3SNLNZO2MPHTORUEFUORL4Y6AIXZGD3GEPE6A`](https://stellar.expert/explorer/testnet/contract/CDB27UUHREM3U32BUGZ3SNLNZO2MPHTORUEFUORL4Y6AIXZGD3GEPE6A) |

Functions: `create_circle`, `join`, `leave` (before the start), `contribute`, `settle`, and the read-only `get_circle`, `round_status`, `coverage_bps`. One contract holds many circles, each with 2 to 20 members.

### Web app

- Reads circles straight from Stellar RPC, live every 10 seconds; every action is signed in the member's own wallet ([Stellar Wallets Kit](https://github.com/Creit-Tech/Stellar-Wallets-Kit)). The server never signs for visitors.
- The faucet only mints test KUSD to accounts with a trustline, at most once per address per hour.
- Member names are optional and stored off-chain (Supabase). Only the organizer can set them, once, right after creating the circle, verified against the create transaction on-chain.
- The Telegram bot runs on a 30-second tick: it posts one live status message per round, reminders before deadlines, payouts and covered misses, and pays out finished rounds itself. Telegram privacy mode stays on; the bot never asks for or accepts secret keys.

## Run it locally

Requirements: Rust 1.84+ with `wasm32v1-none`, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli), Node 22.

```sh
# Contract
cargo test -p kitty
stellar contract build

# Web app
cd web
cp .env.example .env.local   # fill in the testnet keys described there
npm install
npm run dev                  # http://localhost:3000
npm test                     # unit tests (bot, names, fees, invite)
```

Kitty runs on testnet with test money only.
