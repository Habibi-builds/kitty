---
name: Kitty
description: Savings circles with no one holding the money; an airy, warm, floating interface where the circle itself is the page.
colors:
  cream: "#f7f2ec"
  dot: "#e6d9cc"
  surface: "#fdfaf6"
  card: "#fffdfb"
  line: "#efe6dd"
  line-strong: "#e4d7ca"
  espresso: "#2b211c"
  muted: "#7a6a60"
  terracotta: "#b8775a"
  terracotta-ink: "#985c41"
  terracotta-tint: "#f9eee7"
  cocoa: "#8a5a44"
  cocoa-hover: "#74483a"
  badge: "#e3eadb"
  badge-ink: "#596d4e"
  paid: "#7c9473"
  paid-tint: "#e9efe3"
  paid-ink: "#5e7156"
  pending: "#c9973f"
  pending-mark: "#b5852f"
  pending-tint: "#f6ecd8"
  pending-ink: "#886526"
  missed: "#b5573f"
  missed-tint: "#f6e3dc"
  missed-ink: "#a44f39"
typography:
  display:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "52px"
    fontWeight: 500
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  numeral:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "44px"
    fontWeight: 300
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  headline:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.625
  value:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: "tnum"
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1
  badge:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.01em"
  mono:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  card: "22px"
  full: "9999px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  2xl: "32px"
  3xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.cocoa}"
    textColor: "#ffffff"
    typography: "{typography.title}"
    rounded: "{rounded.full}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.cocoa-hover}"
  button-secondary:
    backgroundColor: "{colors.card}"
    textColor: "{colors.espresso}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "44px"
  button-icon:
    backgroundColor: "{colors.card}"
    textColor: "{colors.muted}"
    rounded: "{rounded.full}"
    size: "44px"
  card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.card}"
    padding: "20px"
  chip-neutral:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.espresso}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 10px"
    height: "28px"
  chip-paid:
    backgroundColor: "{colors.paid-tint}"
    textColor: "{colors.paid-ink}"
    rounded: "{rounded.full}"
    height: "28px"
  chip-pending:
    backgroundColor: "{colors.pending-tint}"
    textColor: "{colors.pending-ink}"
    rounded: "{rounded.full}"
    height: "28px"
  chip-missed:
    backgroundColor: "{colors.missed-tint}"
    textColor: "{colors.missed-ink}"
    rounded: "{rounded.full}"
    height: "28px"
  chip-accent:
    backgroundColor: "{colors.terracotta-tint}"
    textColor: "{colors.terracotta-ink}"
    rounded: "{rounded.full}"
    height: "28px"
  badge-live:
    backgroundColor: "{colors.badge}"
    textColor: "{colors.badge-ink}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
    padding: "0 10px 0 8px"
    height: "24px"
  nav:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.full}"
    height: "56px"
    width: "720px"
---

# Design System: Kitty

## Overview

**Creative North Star: "The Quiet Circle"**

Kitty is a ring of people taking turns, so the interface is a ring drawn in thin lines on warm paper. Everything floats: cards, pills and the navigation hover over a cream ground marked with a faint dotted grid, held up by wide, warm, barely-there shadows. Nothing is heavy. Type is small and refined, numerals are tabular, strokes are one or two pixels, and colour arrives only as soft tints that carry meaning.

The density is low on purpose. A member opening a link from the group chat should see, in one breath, whose turn it is, who has paid and how long is left, then read calmly downward into protection and money. Space does the organising that rules and boxes would do elsewhere; the hairline border and the soft shadow are the only structure most surfaces need.

The palette is warm and earthy: espresso text, cocoa for settled things and primary action, terracotta for "now", and sage, honey and clay as the three states of a payment. Every text pairing meets WCAG AA; where a requested hue was too light for small text, a darker "ink" shade of the same hue carries the words and the original hue stays on marks and strokes.

**Key Characteristics:**
- Warm cream ground with a 20px dotted grid; surfaces float above it.
- Very rounded cards (22px) and fully rounded everything else: pills, chips, buttons, nav, focus rings.
- Hairline borders and wide, warm, low-opacity shadows; no hard edges, no hard offsets.
- Geist throughout, medium for headings with tight tracking, light for big numerals.
- Colour is semantic and soft: tinted pills, never loud blocks.
- Plain words and tabular numerals; amounts written as "100 KUSD".

## Colors

A warm, earthen, low-chroma palette on cream, where each accent has one job.

### Primary
- **Deep Cocoa** (cocoa): primary buttons, the arc of rounds already paid out on the ring, the coverage arc, and the "already received" check badge. Cocoa means settled, done, or the one thing to press. Darkens to **Cocoa Shadow** (cocoa-hover) on hover.
- **Terracotta** (terracotta): marks the present: the current-turn halo on the ring, the focus ring, the lit point of the logo mark. Its text form, **Terracotta Ink** (terracotta-ink), sets the active nav link, the "Their turn now" chip and the current row in the fee list, on **Terracotta Blush** (terracotta-tint), which is also the text-selection colour.

### Secondary (status)
- **Sage** (paid / paid-tint / paid-ink): paid this round, deposit paid, never missed; also the live dot and the "Active" circle status.
- **Honey** (pending / pending-mark / pending-tint / pending-ink): not paid yet, round closed, reconnecting, sample data, and the "Forming" status. pending-mark is the slightly deeper honey used for dots and dashed point borders so the graphic holds 3:1 on cards.
- **Clay** (missed / missed-tint / missed-ink): missed a payment, the missed-count badge, and the "Wound down" status.
- **Sage Badge** (badge / badge-ink): the small live-status badge above the page heading.

### Neutral
- **Warm Cream** (cream): page ground and browser theme colour.
- **Grid Dot** (dot): the 1px dots of the background grid, 20px apart.
- **Paper** (card): card surfaces.
- **Linen** (surface): nav, neutral chips, idle states.
- **Hairline** (line): every 1px border and divider; inner guide circle; skeleton base.
- **Hairline Strong** (line-strong): the main ring stroke, tick marks, dashed idle points, scrollbar thumb, hover borders.
- **Espresso** (espresso): headings, values, primary text.
- **Warm Grey** (muted): body copy, labels, secondary text, inactive nav links.

### Named Rules
**The Ink Rule.** A hue that is too light for small text never carries words. Text uses the `-ink` shade on its own tint (terracotta-ink, badge-ink, paid-ink, pending-ink, missed-ink); the base hue is reserved for dots, strokes, halos and borders.

**The Three Meanings Rule.** Sage, honey and clay mean paid, pending and missed (and the circle states that map onto them). They never mean gain or loss, up or down, and they are never decoration.

**The Present Tense Rule.** Terracotta marks what is happening now: the current turn, the current page, the focused element. Cocoa marks what is settled. Do not swap them.

## Typography

**Display Font:** Geist (with ui-sans-serif, system-ui)
**Body Font:** Geist (same family)
**Label/Mono Font:** Geist Mono, for wallet addresses only

**Character:** One modern geometric sans in two moods: medium and tightly tracked for headings, light and large for the numbers people come to read. Everything else is small, quiet and muted.

### Hierarchy
- **Display** (500, 40px on phones / 52px from 640px, 1.05, -0.03em): the page heading only ("Circle #2").
- **Numeral** (300, 44px, 1, -0.03em, tabular): the hero figure inside a card, such as the coverage percentage; the ring centre uses the same voice at 30px / 36px. Units trail in muted at half size ("%", "KUSD").
- **Headline** (500, 16px, -0.02em): a named entity inside a card, such as a member's name.
- **Title** (500, 14px, -0.01em): card titles ("The circle", "Protection", "Pot and pool").
- **Body** (400, 13px, 1.625): explanatory sentences in muted, kept short (about 34 to 42ch).
- **Value** (500, 14px, tabular): amounts and facts in espresso, right-aligned in rows.
- **Label** (500, 12px): chips, fact labels, hints, footer.
- **Badge** (500, 11px, +0.01em): the live-status badge only.

### Named Rules
**The Tabular Rule.** Every number that can change (amounts, counts, countdowns, round numbers) is set with tabular numerals so live updates never shift the layout.

**The Small Voice Rule.** Running text stays between 12px and 15px. Size is reserved for the heading and the one hero numeral per card.

## Layout

Mobile-first, centred, single column on phones. Content sits in a 1080px container with 16px side padding (24px from 640px), 40px below the nav (64px from 640px). The header block (badge, heading, status chips, countdown chips) is centred. From 1024px the content becomes a 12-column grid: the ring card and member detail take 7 columns on the left, the protection and money cards stack in 5 columns on the right. Cards in a column are separated by 20px. Card padding is 20px on phones and 24px from 640px; the ring card opens to 32px. On phones, an ended circle's summary moves above the member detail so the story reads first.

The ring scales to the container width, capped at 420px, and stays square. Chips wrap and centre beneath it with 6px gaps. Every interactive target is at least 44px.

## Elevation & Depth

Depth is lift, not layering: surfaces float above the dotted ground on wide, warm, very soft shadows tinted from brown (rgb 90 60 40), always paired with a hairline border so edges stay crisp without weight. There are three steps and no others.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 8px 30px rgb(90 60 40 / 0.06), 0 1px 2px rgb(90 60 40 / 0.03)`): every card.
- **Nav** (`box-shadow: 0 6px 24px rgb(90 60 40 / 0.06), 0 1px 1px rgb(90 60 40 / 0.03)`): the floating navigation pill, with a 90% surface fill and backdrop blur.
- **Pop** (`box-shadow: 0 14px 40px rgb(90 60 40 / 0.1), 0 2px 6px rgb(90 60 40 / 0.05)`): a selected member point on the ring.

### Named Rules
**The Warm Float Rule.** Shadows are wide, low-opacity and warm-tinted. No grey or black shadows, no hard offset shadows, no shadow without a hairline border beside it.

## Shapes

Two radii only: 22px for cards and fully rounded for everything else (buttons, chips, badges, nav, skeleton bars, the current fee row, and the focus ring itself). Lines are hairlines: 1px borders, a 1.25px ring stroke, 1.5px point borders, 2px for the cocoa progress arc and 4px for the coverage arc, all with round caps. Circles recur as the brand geometry: the ring, its points, the logo mark (five points on a thin ring, one lit in terracotta), the coverage semicircle.

## Components

### Buttons
Soft, round and few.
- **Shape:** fully rounded, 44px tall.
- **Primary:** cocoa fill, white 14px medium text, 20px side padding; hover deepens to cocoa-hover over 200ms.
- **Secondary:** paper fill, hairline border, espresso 13px medium text, a 1px soft lift; hover strengthens the border to line-strong.
- **Icon button:** 44px circle, paper fill, hairline border, muted 16px line icon (1.6 stroke); hover darkens icon to espresso and border to line-strong.
- **Focus:** the global ring, 2px terracotta outline with a 3px offset, fully rounded.

### Chips
- **Style:** 28px tall, fully rounded, 1px border in the tone's hue at about 25% opacity, 12px medium label, optional 6px dot or 14px line icon before the text.
- **Tones:** neutral (linen, espresso), idle (linen, muted), accent (terracotta tint and ink), paid, pending, missed (tint background, ink text, base-hue dot).
- **Use:** circle status, round progress, countdowns, member state, the ring's legend with tabular counts. Chips are read-only labels, not buttons.

### Live Badge
24px sage pill with an 11px label and a sage dot that pulses softly. It states a live fact about the data ("Live on Stellar testnet"); when the data is not live it becomes a honey chip that says so.

### Cards / Containers
- **Corner Style:** 22px.
- **Background:** paper (card).
- **Shadow Strategy:** Float (see Elevation & Depth).
- **Border:** 1px hairline.
- **Internal Padding:** 20px, 24px from 640px; internal sections divide with a hairline top border and 16px padding.
- **Rows:** label left in 13px muted, value right in 14px medium espresso tabular, hairline dividers, 10px vertical padding.

### Navigation
A floating pill, centred, sticky 12px from the top (20px from 640px), 56px tall, at most 720px wide, linen at 90% with backdrop blur, hairline border and the Nav shadow. Logo mark and "Kitty" (15px medium) on the left, 13px links in the middle (active in terracotta-ink medium with `aria-current`, others muted, darkening to espresso on hover; only the active link shows on phones), a secondary button on the right.

### The Circle (signature)
Members as numbered points on a thin ring in turn order, clockwise from the top. A faint inner guide circle, tick marks between turns, and a cocoa arc tracing the rounds already paid out. Points are 40px (34px past 8 members, 28px past 12) inside 44px buttons; their fill and border carry the member's state (sage tint for paid, dashed honey for not paid, clay tint for missed, dashed line-strong for idle). The current turn wears a terracotta halo. Small badges sit on the point: a cocoa check for "already received", a clay count for missed payments. Hover, tap or arrow keys select a member and open the detail card; the selected point lifts with the Pop shadow. The centre states the round's one fact in the Numeral voice. Motion: the ring stroke draws in once (1.4s, ease-out-expo), arcs ease between values (700ms), points scale gently (300ms). Under reduced motion all of it is instant.

### Coverage Arc
A semicircle meter, 4px hairline track with a cocoa value arc, the percentage in the Numeral voice beneath it, "protected" in muted, and one plain sentence explaining it.

### Loading and Empty States
Skeletons mirror the real layout (same cards, the ring drawn as static circles) with a slow warm shimmer between line and a lighter linen. Not-found and offline states centre an icon (the logo mark or a line icon), a short headline, one calm sentence, and one primary button.

## Do's and Don'ts

### Do:
- **Do** put every surface on the cream dotted ground and give it a hairline border plus a warm Float shadow.
- **Do** use the `-ink` shade for any text on a tint, and keep base hues for dots, strokes and borders.
- **Do** set every changing number with tabular numerals and write amounts as "100 KUSD".
- **Do** keep text between 12px and 15px in muted, with only the heading and one hero numeral per card large.
- **Do** use terracotta only for the present (current turn, active link, focus) and cocoa for settled progress and the primary action.
- **Do** keep targets at 44px minimum and use the global terracotta focus ring.
- **Do** keep motion to one entrance and gentle eases (ease-out-expo), and honour reduced motion.

### Don't:
- **Don't** use sage, honey or clay for gain, loss or decoration; they mean paid, pending and missed.
- **Don't** fill large areas with status colour; status lives in tinted pills and small marks.
- **Don't** use grey or black shadows or hard offset shadows.
- **Don't** introduce a serif face or a second sans; Geist and Geist Mono (addresses only) are the whole family.
- **Don't** add radii other than 22px cards and fully rounded pills.
- **Don't** use crypto jargon in the interface ("contract", "invoke", "bps"); say "Pay this round", "Protected", "Your turn".
