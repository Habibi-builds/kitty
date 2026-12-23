---
version: 1
slug: "web-app-circle-id-page-tsx"
primary_target: "web/app/circle/[id]/page.tsx"
related_targets: []
---

# Surface: circle page (/circle/[id])

Scope: one read-only screen showing a single savings circle, live from Stellar testnet. Visitor mode: Operate (a member checks the state of their circle). Code-led build (app screen).

Audience and job: a member on a phone, arriving from a group-chat link, wants within seconds: whose turn it is, who has paid this round, how long until the deadline, and whether their money is safe. Judges are secondary.

Content: circle number, status (Forming / Active / Completed / Wound down), round X of N, countdown to round deadline and to end of grace period, every member in turn order with state (paid this round, not paid, missed before, already received), coverage, this round's pot, protection pool, each turn's fee, and an ended-circle summary (per member: put in vs got back). Loading skeleton, not-found, network error. Polls every 10 s.

Constraints: plain words only (no "contract", "bps", "invoke"); amounts as "100 KUSD"; WCAG AA; 44px targets; visible focus; subtle motion; reduced-motion respected. No wallet yet ("Connect wallet" is inert).

Memorable moment: The Circle, members as points on a thin ring in turn order, the current turn lit.

## Direction contract

THESIS: The circle is the interface: a savings circle is literally a ring of people taking turns, so the page leads with that ring drawn live, not with a dashboard of stat tiles. Refuses the category default of a table of members plus KPI cards.

OWN-WORLD: Warm cream #F7F2EC ground with a faint 20px dotted grid (#E6D9CC); floating surfaces #FFFDFB / #FDFAF6 with hairline #EFE6DD borders and wide soft shadows; espresso #2B211C headings in Geist, light weight, tight tracking; muted #7A6A60 small text; terracotta #B8775A for the active/current marker; deep cocoa #8A5A44 primary pills; sage, honey and clay as soft tinted pills for paid, pending, missed. Thin strokes, rounded-full chips, tabular numerals.

STORY: The visitor sees the circle's status and round, sees the ring with who has paid and whose turn it is, reads the countdown, then reads how protected the remaining members are and where the money sits; when the circle has ended, they read a calm account of who put in and got back what.

FIRST VIEWPORT: Floating pill nav centred at top. Below, centred: tiny sage "Live on Stellar testnet" pill, then "Circle #2" heading with status pill and "Round 3 of 5" plus countdown chips beneath. On mobile the ring follows directly, full width (about 320px), legend chips under it. On desktop: two columns, ring card left (about 7/12), right column stacks the coverage arc card and the pot and pool card. Primary action: none yet (read-only); the nav's Connect wallet pill is the only button.

FORM: Pinned whole by the user; seed: none (pinned). Quoted: "airy, minimalist, light and floating, like the screenshot", "Floating pill navigation bar centered at the top", "SIGNATURE ELEMENT, 'The Circle': members drawn as points around a ring in turn order, with thin elegant strokes", "Coverage meter: a large thin arc".

Signature interaction: hover or tap a member point to open its detail card (shortened address, turn, deposit left, received); keyboard focusable with arrow-key navigation around the ring. Motion grammar: one entrance, the ring's stroke drawing in once; state changes cross-fade; countdown ticks without layout shift.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
