# Light reskin toward the CoinGecko brand kit: short design

Date: 2026-12-12 · Size: small change (theme tokens + a few components)

## Intent
Give the dashboard a light touch of the CoinGecko look (the hackathon organiser) without
looking like an official CoinGecko product. Rename the app to fit "Long Tail".
Track lens stays the same: correct, sourced numbers and visible risk come before style.

## Approaches
- **A. Light reskin (picked by the user).** Keep the share-certificate identity and layout. Swap
  palette and fonts to the CoinGecko brand kit, and add the official logo attribution.
- B. Dark trading terminal (Moon Night background). Rejected: bigger change, loses identity,
  and the brand kit's dark neutral values were not available.
- C. Copy the CoinGecko site's look. Rejected: reads as endorsement, which the attribution guide forbids.

## Design
**Tokens (`app/globals.css`).** Pages already use semantic tokens, so most of the change is here.

| Token | Now | New | Note |
|---|---|---|---|
| paper (page bg) | #e9eee8 | #F5F7F4 | light neutral, my call (brand neutral hex not published in text) |
| card | #f6f8f4 | #FFFFFF | Moon Light |
| ink | #17211d | #0D1217 | Moon Night |
| mute | #56635d | #59636B | my call, ≥4.5:1 on paper and card |
| rule | #c6d0c8 | #E1E6E0 | my call |
| engrave (links, accent text) | #24427a | #19412D | Forest Green, ~11:1 on white |
| gecko (new) | n/a | #4BCC00 | Gecko Green: **chrome only** (guilloché, active nav, logo mark, focus ring). Never text on light, never data |
| gecko-soft (new) | n/a | #A6EF5F | Bright Green: hover/active fills |
| buy | #23744a | #1A7F45 | our own, kept apart from brand green so data colours stay honest |
| sell | #a93545 | #C0362C | our own (brand Danger Red is reserved for CoinGecko's design system) |
| warn | #8a5a00 | unchanged | |

**Type.** Inter (700 headlines, 600 subtitles, 400 body, tabular numbers) replaces Bricolage and
Instrument Sans. JetBrains Mono replaces IBM Plex Mono for numbers and addresses. Both are loaded
through `next/font/google`. Eyebrows, table headers and status badges become sentence case, with
no all-caps and no wide letter-spacing.

**Header.** New name and a small tail-curl glyph in Gecko Green (my own drawing, not gecko-like,
per the kit's rule against marks resembling its symbol). The guilloché band is tinted Gecko Green
at low opacity. The active nav pill gets a gecko-soft fill. A "Data as of …" freshness pill moves
into the header.

**Attribution.** The CoinGecko and GeckoTerminal combination-mark logos come from the official
brand kit zip, unmodified, in `public/brand/`. Each one gets "Data provided by" / "On-chain data
provided by" text and links to coingecko.com / geckoterminal.com. They go in the footer and in the
`Sources` line under each data table. The existing text credits stay. There is no endorsement wording.
If the logo download is not approved, we stay text-only, which is still compliant.

**Small UX.**
1. A headline-numbers row on the Flows page: proven wallets, leader vs follower return, cost
   of being late. It uses existing calculations only, and each number keeps its source tooltip.
2. A sticky first column on wide tables for mobile.
3. A unit test asserting WCAG contrast ≥4.5:1 for every text/background token pair.

**Name.** "Tail or Fade". *Tailing* means copying a trade, *fading* means taking the opposite side, and
the tail ties in the gecko (who drops its tail when in danger) and Long Tail. It goes in the
header, `<title>`/metadata, README and demo script. The repo and package name are unchanged.

## Non-goals
No layout restructure, no dark mode, no new data or endpoints, and no use of "Gecko"/"CoinGecko" in the
product name.

## Verification
Typecheck, unit tests (including the contrast test), and a dev-server screenshot of each page.
