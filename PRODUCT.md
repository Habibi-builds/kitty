# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: members of a rotating savings circle (ajo, susu, tanda) checking it on their phone, usually after tapping a link shared in the group chat (a Telegram bot will post updates later). They want to know, at a glance: whose turn it is, who has paid this round, how long is left before the deadline, and whether their money is safe.

Secondary: hackathon judges (Stellar Hacks: Full Orbit, deadline 2026-12-29) seeing Kitty for the first time, and the circle's organizer, who has no special powers.

## Product Purpose

Kitty replaces the human collector of a savings circle with a Soroban smart contract on Stellar. Members pay a fixed amount each round; each round one member, in a fixed turn order, receives the pot. Success: members trust the circle without trusting a person, because the rules (deposits, a protection pool, fair loss-sharing) are enforced and visible.

## Positioning

No one holds the money, including the organizer. Every member pays a deposit; each turn pays a small fee into a shared protection pool; a missed payment is covered from the member's own deposit first, then from the pool; if it cannot be covered, the circle winds down and shares the loss by rule (members who never missed are repaid first) instead of the loss landing on whoever's turn was last. "Coverage" tells members how much of the risk from already-paid members is protected.

## Operating Context

- One deployed contract holds many circles, identified by number (e.g. Circle #2).
- Runs on Stellar testnet with a test token KUSD (7 decimals). Contract and token IDs live in `deployments/testnet.json`.
- Anyone can trigger the end of a round ("settle") once everyone paid or the round plus grace period has passed.
- Circle states: Forming (waiting for members to join and pay deposits), Active, Completed, Wound down.

## Capabilities and Constraints

- Read-only web views for now; wallet connection comes later.
- Contract stores, per member: joined, paid this round, received, deposit left, pool debt, missed count, total paid in, total received. It does not store payout and refund separately.
- Turn fee per turn is set at creation (max 20%).
- Language must avoid crypto jargon: "Pay this round", "Protected", "Your turn"; never "invoke", "contract", "bps". Amounts shown as "100 KUSD".

## Brand Commitments

- Name: Kitty.
- The user pinned the visual system for the web app (palette, Geist headings, floating pill nav, soft cards, chips, status tints) and supplied a reference screenshot of an airy, minimalist, floating style; that pin is recorded in the surface brief and DESIGN.md, not here.

## Evidence on Hand

- Live testnet data: circle 1 and circle 2 on contract `CDPOGLBDIDK3PV4EZEBGIWGXQZSW6X2OD6MYQJT4N7CX6MYFNGW2PPLS`, both wound down by the demo scenario (member 1 defaulted twice).
- 16 passing contract tests and an on-chain demo script (`scripts/demo.ps1`).
- No real users, testimonials or metrics exist; never invent them.

## Product Principles

1. The rules are the collector: show what the contract enforces, never imply a person decides.
2. Calm clarity over alarm: misses and wind-downs are explained plainly, without blame or red alerts.
3. Glanceable on a phone first: turn, payments, deadline, safety.
4. Every number shown comes from the chain, in plain words.

## Accessibility & Inclusion

WCAG AA contrast for every text/background pair, 44px minimum tap targets, visible focus states, subtle motion only (respect reduced motion). Members may have low-end phones and slow connections.
