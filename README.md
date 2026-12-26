# Kitty

**A rotating savings circle where a Soroban contract replaces the human collector.**

Live on Stellar testnet: **https://kitty-nine-amber.vercel.app**

Millions of people save in rotating circles (ajo, susu, tanda, chit fund): everyone pays a fixed amount each round, and each round one member takes the whole pot. They work on trust in a collector, and they break when someone takes their pot early and stops paying. Kitty keeps the circle and removes the collector: no one holds the money, including the organizer, and a missed payment is covered by rules everyone can see.

**Who it's for:** people who already save this way with friends, family, coworkers or a market group, and organizers who are tired of holding everyone's cash and chasing late payers. Kitty is built for phones, plain words and group chats. Members see "Pay this round" and "Your turn", not transactions.

## Try it in 3 minutes

1. Open **[/try](https://kitty-nine-amber.vercel.app/try)** and connect a Stellar wallet set to **Testnet** (Varial/Freighter, xBull, Albedo, Lobstr and others).
2. Tap **Get test money**: it creates your testnet account if needed, adds a KUSD trustline and sends test KUSD.
3. Start a 3-minute circle with two helper members. Choose whether a helper skips a payment, then watch the deposit and protection pool cover it.

Or:

- **[Start your own circle](https://kitty-nine-amber.vercel.app/new)**: pick members in turn order (with optional names), the amount, the round length and the fees, then sign once.
- **[Watch a real circle](https://kitty-nine-amber.vercel.app/circle/2)**: circle #2 closed early when a member stopped paying. See where every coin went.
- **Telegram:** add [@usekittybot](https://t.me/usekittybot) to a group and send `/link <circle number>` to get round updates, reminders and payouts.

## The problem

Rotating savings circles are one of the oldest ways people save: ajo and esusu in Nigeria, susu in Ghana, tanda in Mexico, chit funds in India. A group agrees on an amount. Every round everyone pays in, and one member takes the whole pot, until everyone has had a turn.

It works, but it runs on trust:

- **One person holds the money.** The collector can disappear with it, lose it or play favourites with turns.
- **Early takers can walk away.** A member who gets the pot in round 1 and then stops paying leaves the last members short.
- **Nobody can check.** The records live in a notebook or a chat history.

## How it works

1. **Create a circle.** The organizer picks the members in turn order (2 to 20, with optional names), the amount, how long each round lasts and the Fair Turns fees. The site shows the whole circle in plain words, including what each member will receive. The organizer signs once with their own wallet and gets an invite message for the group chat.
2. **Members join and lock a deposit.** Each member opens the link, connects their Stellar wallet and taps **Join**, which locks one contribution as a deposit. The deposit comes back at the end. A member can leave, and get the deposit back, any time before the circle starts.
3. **Each round, everyone pays.** Once all members have joined, round 1 starts. Everyone pays the amount, and the member whose turn it is receives the pot.
4. **Early turns pay a small fee.** Getting the pot early is like a loan from the others, so early turns pay a small fee, for example 2% on turn 1, falling to 0% on the last turn. The fee goes into the circle's protection pool, never to a person.
5. **Anyone can end a round.** Once everyone has paid, or the deadline plus a grace period has passed, anyone, including the Telegram bot, can end the round. Nobody can hold the circle hostage.
6. **A missed payment is covered.** The round still pays out in full: first from the member's own deposit, then from the protection pool. The member who missed owes it back from their own pot.
7. **If a miss can't be covered, the circle winds down.** It closes early and shares out everything it holds by fixed rules. Members who never missed are repaid first.
8. **At the end,** every member who stayed current gets their deposit back plus a share of what's left in the pool.

Every circle page also shows **coverage**: how much of the risk from members who already took their pot is protected by deposits and the pool.

## How the money is protected

| Rule | What it does |
|---|---|
| **Deposit** | Every member locks one contribution when joining. It comes back at the end. |
| **Fair Turns fee** | Early turns pay a small fee (for example 2% on turn 1, falling to 0% on the last turn), because getting the pot early is like a loan from the others. Fees go into the circle's protection pool, never to anyone. Capped at 20%. |
| **Missed payment** | Covered from the member's own deposit first, then from the pool. The member owes that back from their own pot. |
| **Wind-down** | If a miss can't be covered, the circle closes early and shares out what it holds by rule. Members who never missed are repaid first, so the loss doesn't land on whoever's turn came last. |
| **No admin** | There is no withdraw or admin function. The organizer only creates the circle; they can't touch the money, change the rules or remove anyone. Anyone can end a round once everyone has paid or the deadline (plus a grace period) has passed. |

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

Some transactions to check, from [circle #2](https://kitty-nine-amber.vercel.app/circle/2). Five members paid 100 KUSD a round. Member 1 took round 1's pot and then stopped paying. Their deposit covered round 2, and in round 3 the circle wound down:

| Step | Transaction |
|---|---|
| Contract deployed | [`7394533501c7…1116d2`](https://stellar.expert/explorer/testnet/tx/7394533501c7f4631b8968e40e04c5a58929ec4b6f71e1b0443aadcbdc1116d2) |
| `create_circle` | [`3f65284e4132…2e1fd3`](https://stellar.expert/explorer/testnet/tx/3f65284e4132b927bb9d245f12e54bde8691803bfbb55219914c3d43d32e1fd3) |
| Round 1 `settle`: pot paid out, Fair Turns fee to the pool | [`1a70cfdee2f4…993aed`](https://stellar.expert/explorer/testnet/tx/1a70cfdee2f441fdc4e919ff553701b995a642223dd0f30359c812de0b993aed) |
| Round 2 `settle`: member 1's missed payment covered | [`725c64ef57f5…326c35`](https://stellar.expert/explorer/testnet/tx/725c64ef57f51d330a5cfb946e1141799637ab20d419d210f138212121326c35) |
| Round 3 `settle`: wind-down shares out what's left | [`1cbd28222486…112a91`](https://stellar.expert/explorer/testnet/tx/1cbd2822248660d84b2bcee0b6d2cb7bfea5040008e4a3ae890d72be56112a91) |

Every transaction of that run is listed in [deployments/testnet.json](deployments/testnet.json).

### Web app

- Reads circles straight from Stellar RPC, live every 10 seconds; every action is signed in the member's own wallet ([Stellar Wallets Kit](https://github.com/Creit-Tech/Stellar-Wallets-Kit)). The server never signs for visitors.
- The faucet only mints test KUSD to accounts with a trustline, at most once per address per hour.
- Member names are optional and stored off-chain (Supabase). Only the organizer can set them, once, right after creating the circle, verified against the create transaction on-chain.
- The Telegram bot runs on a 30-second tick: it posts one live status message per round, reminders before deadlines, payouts and covered misses, and pays out finished rounds itself. Telegram privacy mode stays on; the bot never asks for or accepts secret keys.

## How to run

The quickest way is the live site: **https://kitty-nine-amber.vercel.app**. Everything below already runs there.

Requirements: Rust 1.84+ with `wasm32v1-none`, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli), Node 22.

**The one command that starts the demo** (from the repo root):

```sh
cd web && npm install && npm run dev     # then open http://localhost:3000/circle/2
```

That needs no environment variables. The app reads the deployed testnet contract directly, so you can open any circle and connect a wallet. You can also pay into a circle you're in, or start your own with `/new`.

Tests:

```sh
cargo test -p kitty          # 16 contract tests
stellar contract build       # builds the contract to target/wasm32v1-none/release/kitty.wasm
cd web && npm test           # unit tests (bot, names, fees, invite)
```

### Environment variables

Only the server features need these. Copy `web/.env.example` to `web/.env.local` and fill in your own **testnet** values. Never commit them.

| Variable | Used by | What it is |
|---|---|---|
| `KITTY_ISSUER_SECRET` | Get test money (`/api/faucet`) | Secret key of the KUSD issuer account |
| `KITTY_TRY_ORGANIZER_SECRET` | Try it (`/api/try`) | The try circle's organizer account |
| `KITTY_HELPER_A_SECRET`, `KITTY_HELPER_B_SECRET` | Try it | The two helper members |
| `KITTY_TRY_TOKEN_SECRET` | Try it | Any long random string; signs the `?try=` link |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Member names, bot | Supabase project (run `supabase/migrations/` in order) |
| `TELEGRAM_BOT_TOKEN` | Bot | Token from @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Bot | Any long random string, sent by Telegram with each update |
| `KITTY_BOT_SECRET` | Bot | The bot's own testnet account, used only to pay out ready rounds |
| `CRON_SECRET` | Bot keep-alive | Any long random string |

The faucet only works with the secret key of our KUSD issuer, which isn't shared. A local copy can still read circles, but for test KUSD use **Get test money** on the live site, or deploy your own token and change the IDs in `web/lib/config.ts`.

## Current status and next steps

Everything above works today on Stellar testnet. Before real money:

- **Mainnet with a real stablecoin.** Kitty uses KUSD, a test token. The next step is USDC on Stellar mainnet.
- **An external audit** of the contract. It has 16 tests today.

Good to know when you try it:

- The two helpers in "Try it" are accounts run by our server, so you can finish a whole circle on your own. They pay by themselves, or skip a payment if you ask.
- Member names are optional and kept in a database, not on-chain. Only the money and the rules are on Stellar.
- The Telegram screens in the demo video are built from the bot's real messages for a real circle. The bot itself is live at [@usekittybot](https://t.me/usekittybot).
