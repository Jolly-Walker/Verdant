# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Verdant is a discretionary multi-chain DeFi portfolio manager (Next.js 14 App Router, TypeScript) for on-chain power users managing $100K–$10M across Ethereum, Arbitrum, Base, and Solana. The user makes every allocation decision; Verdant makes executing them fast and transparent via an N-step transaction sequencer with mandatory pre-signature simulation. The app and all tooling live in `frontend/` — run every command from there. `SPECS.md` is the product/architecture source of truth. Hard rules that have caused real bugs when ignored live in "Non-negotiable conventions" below; product scope and security guardrails are in "Scope & guardrails".

## Commands

All commands run from `frontend/` (package manager is `bun`):

```bash
bun run dev          # Next dev server (localhost:3000)
bun run build        # production build
bun run lint         # next lint / eslint
bun run check        # Biome lint + format check (read-only); check:fix to apply
bun run format       # Biome format --write
bun run test         # Vitest (run mode)
bun run typecheck    # tsc --noEmit

# Drizzle (DB) — needs DATABASE_URL
bun run db:generate  # generate migration from lib/db/schema.ts
bun run db:migrate   # apply migrations
bun run db:push      # push schema (dev)
bun run db:studio
```

Single test / filtering (do **not** use `bun test` — it bypasses Vitest's config and globals like `vi`):

```bash
bun run test path/to/file.test.ts      # one file
bun run test -t "substring of name"    # by test name
```

CI (`.github/workflows/ci.yml`) runs `bun install --frozen-lockfile`, then lint (ESLint), `check` (Biome), `typecheck`, `test`, and `build` — all five must pass.

Tests mock `server-only` (`vi.mock('server-only', () => ({}))`) and external I/O (`fetch`/`fetchWithTimeout`, RPC `readContract`, data clients). There is no live network in tests.

## Architecture

### Plugin registry pattern — the extensibility core
Every chain, protocol, bridge, and swap aggregator is a self-contained plugin implementing an interface in `lib/plugins/types/`, registered in the matching `lib/plugins/*/index.ts` (`CHAIN_REGISTRY`, `PROTOCOL_REGISTRY`, `BRIDGE_REGISTRY`, `SWAP_REGISTRY`). Core code dispatches through these registries — adding an integration should mean adding one plugin file and one registry line, nothing else.

- **Protocol plugins** expose `fetcher.fetchPositions`, `builder.buildTx`/`describeAction`, and optional `rewards`. They build unsigned txs (viem `encodeFunctionData`) against official protocol ABIs — Verdant deploys **no** custom contracts. `unavailableReason` in `protocols/metadata.ts` withholds a protocol from live mode (Euler today, whose vaults cannot be verified). Throw `BuildRefusal` for a reason the user should read; other errors stay on the server. A Morpho step names its vault in `extraParams.vaultAddress`, and a deposit goes only to a vault Morpho lists.
- **ERC-4626 vaults** share one plugin, `protocols/erc4626.ts`. To offer another, check it by hand and add it to `constants/vaults.ts`, with its DefiLlama pool id and a few large holders. `lib/server/vaultChecks.ts` decides whether a listed vault is offered now (SPECS §6.4), and a check that cannot run counts as failed. Never let those checks block a withdrawal. Name a position's venue with `getVenueName`, not `getProtocolDisplayName`, so a vault shows its own name.
- **Bridge plugins** expose `getQuote` → `buildBridgeTx` → `pollStatus`. `pollStatus(txHash, fromChain, context?)` takes an optional context (NEAR Intents needs `depositAddress`, Across `orderId`; both are saved on the step's `route`). `buildBridgeTx` returns every transaction to sign, an exact approval first when the bridge pulls the token. Across returns calldata: it is used only if it is byte for byte the deposit Verdant expects. A bridge that cannot carry a step through to delivery sets `unavailableReason` and is not offered (CCTP and CCIP today).
- Real integrations call live APIs/RPC (Across, Circle IRIS for CCTP, Chainlink on-chain `getFee`, 1Click for NEAR Intents, Morpho Blue GraphQL, Pendle Convert API, 1inch v6.0, DefiLlama for APYs). Several need server-only keys (e.g. `ONEINCH_API_KEY`, `ACROSS_API_KEY`) and return `null`/fail-soft when unavailable rather than throwing.

### Request flow & the server-only boundary
Client hooks (`hooks/`) → `app/api/**/route.ts` → `lib/` implementations. **All third-party API keys are server-side only.** Code that touches keys imports `'server-only'` and lives under `app/api/` or `lib/server`/`lib/data`. Only `NEXT_PUBLIC_*` env vars may reach the client bundle.

Server code reads env vars through `lib/server/env.ts` (`getServerEnv()` / `getServerEnvOrWarn()`), never raw `process.env` — it zod-validates, treats blank strings as unset, and logs a one-time warning naming the consequence of a missing key. Exception: `NEXT_PUBLIC_*` vars must stay as literal `process.env.NEXT_PUBLIC_X` reads (Next.js inlines them at build time), so they are deliberately not in the module.

Every route validates input via `lib/validation` helpers (`parse`/`parseQuery`/`parseJson` + primitives like `evmAddressSchema`, `chainSchema`); they return a ready 400 or typed data. Rate limiting (`lib/server/rateLimit.ts`, in-memory **per-instance** — swap for a shared store in multi-instance prod) is applied per SPECS §19 (60/min positions, 10/min simulate + plan).

### Transaction sequencer (the core feature)
A `SequencePlan` is a DAG of `SequenceStep`s (`dependsOn`), persisted in the `sequence_plans` table. `lib/sequencer/engine.ts` owns serialization (BigInt↔string, Date↔ISO), step-selection helpers (`getActiveStep` = next pending step with confirmed deps; `getFocusedStep` = the step the UI should highlight, including simulating/ready/failed), and DAG/cycle validation — put new step-state logic there, not in pages. Templates in `lib/sequencer/templates/` (e.g. `deleverageAave` computes optimal repay/withdraw cycles with BigInt) produce plans. **Template builders must stay client-safe** — no `'server-only'` imports anywhere in their import graph (UI components import them for previews; only `bun run build` catches a violation, not tests or typecheck). Execution is **one step at a time**: a step must pass the mandatory **simulation gate** (`lib/simulation/simulate.ts` — `eth_simulateV1` + optional Tenderly, Solana via web3.js) before the sign prompt; the next step unlocks only after on-chain confirmation. A step holds a list of `transactions` (approve, then supply): what is left of it is simulated together, each signature is followed by a new simulation, and the step is `confirmed` only when the last one is mined (and, for a bridge, delivered: `bridging`). A step after a bridge spends at most what the bridge delivers (`withDeliveredAmount`). Never move a `signing` step back without proof that nothing was sent (`recoverStep`). Cost preview (`lib/costPreview/calculator.ts`) iterates plan steps for itemized gas/bridge/yield breakdown.

There are **two distinct sequence UIs**, both POST `/api/sequencer/plan` — not duplicates: `components/sequence/` is the pre-built **template** flow; `components/sequenceBuilder/` is the freeform **custom** builder. The custom builder is a React Flow canvas: `@xyflow/react` is client-only and **every import of it is confined to `components/sequenceBuilder/canvas/`**, while the graph/palette/summary logic lives in `lib/sequenceBuilder/canvas.ts` — pure, React-free, no `@xyflow/react` import — so it stays unit-testable under Vitest's `node` environment. `SequenceBuilderModal` loads `SequenceCanvas` via `next/dynamic({ ssr: false })` so React Flow stays out of the dashboard chunk — don't replace that with a static import. Keep that split when extending the canvas.

### Data layer
DB access is Drizzle ORM over `postgres-js` (`lib/db/client.ts` lazy server-only client, `lib/db/schema.ts` typed source of truth). Route handlers contain no raw DB access — typed repositories in `lib/data/*` own all queries. Postgres `numeric` columns arrive as strings; repositories convert to `number` at their boundary. SQL migrations in `supabase/migrations/` are canonical; mirror changes into `lib/db/schema.ts`.

### Positions data flow
`components/positions/PositionsProvider.tsx` owns the single `/api/positions` fetch for a page subtree; `usePositions()` only reads that context and **throws without a provider** — mount `PositionsProvider` above anything that reads positions (the dashboard wraps its whole page, modals included). This exists because `/api/positions` is rate-limited (60/min) and an un-deduped fetch-per-card self-inflicts 429s.

### Demo mode
`NEXT_PUBLIC_DEMO_MODE` is a build-time constant. `useWallet`/`useSequencer`/`useSequenceCost`/`useBridges`/`useHarvest`/`useRewards`/`useHarvestHistory`/`useAutoCompoundSettings` branch at the top to `useDemo*` variants to avoid conditional-hook violations; for positions the branch lives inside `PositionsProvider`. Pure demo logic lives in `lib/demo/`: plans come from the real template builders, costs are derived from the plan's own steps, and plans and claims persist in `sessionStorage`. No demo variant may reach a wallet, and every transaction hash renders through `components/ui/TxLink` so a demo hash never links to an explorer.

### Design system ("Understory")
The page is a forest floor. Content sits on calm ground, some of it pressed in as hollows, and living moss grows along one or two edges. Dark only.

**Colour.** `tailwind.config.ts` holds every colour, exported as `palette`. Components use the class names, CSS uses `theme()`, WebGL and RainbowKit read `palette`. Never write a hex in a component or stylesheet.

| Token | For |
|---|---|
| `floor-fern` | the open page |
| `floor-wet` | a hollow: a panel, a dialog, whatever is chosen |
| `floor-bank` | the darkest ground: fields, troughs, tooltips |
| `floor-step`, `floor-lift` | a raised button or chip, and its hover |
| `lichen`, `lichen-soft` | text, and secondary text |
| `foxglove`, `foxglove-pale`, `foxglove-ink` | **something you can do**: the fill, the same as text, text on the fill |
| `primrose`, `primrose-ink` | **debt, cost or risk**, and text on it |
| `rowan`, `rowan-pale` | an error: fill, text or border. Always with an icon or words |
| `moss-shade` | moss where none can be drawn |

- Foxglove and primrose mean nothing else. One filled foxglove button per region; other actions are `btn-secondary` or `btn-quiet`.
- Green never means "good". A gain is `lichen` with a word: "earns 4.20%".
- `foxglove-pale` and `rowan-pale` fail 4.5:1 on `floor-step`. Use `lichen` there. Plain `foxglove` is a fill, never text.

**Type.** `font-display` (Red Hat Display, 700 to 900) for headings and key figures, `font-sans` (Red Hat Text) for the rest. Figures are tabular everywhere. Nothing under 14px. Prefer a sentence to a label and value. Never print a figure that has not loaded: say it is loading or did not load, and keep $0 for a real zero.

**Not used.** Serif, monospace, small caps labels, 01/02/03 numerals, hairline rules, accent bars, glow, gradients on text, boxes inside boxes, emoji.

**Recipes** (`app/globals.css`): `.btn` with `-primary`, `-secondary`, `-quiet`, `-sm`, `-lg`; `.link`; `.field-label`; `.field-input` for inputs and selects, which styles `aria-invalid` and `disabled` itself. There is no danger button: a risky action is still an action, so put the risk in primrose words beside it.

**Primitives.** Use these instead of restyling inline.
- Page: `layout/Page` (ground, header, `<main>`, demo notice; `wide` for two columns), `layout/AppHeader`, `layout/DemoNotice`.
- Ground: `ui/Clearing`, `ui/Modal` (`md|lg|xl|2xl`, `subtitle`, `footer`). A dialog is already a hollow, so no panels in it.
- Content: `Figure` (inside a `<dl>`, `owed` for debt and cost), `Row` (an `<li>`), `HealthMeter` and `HealthFactor`, `Badge`, `FilterChip`, `TxLink`, `Spinner`.
- Trouble: `WarningBanner` (`warning` for a risk, `error` for a failure), `FieldError`.

React Flow is themed through its `--xy-*-default` properties in `canvas.module.css`, not colour props.

#### Moss
`components/moss/`. The ground is bare unless you plant it.

```tsx
<MossGround edges={{ bottom: 190 }}>               {/* px deep from a page side, or px out from a corner */}
  <Row id="row-1" ... />
  <Clearing id="detail" bleed="top right" bank={{ left: 104, 'bottom right': 262 }}>...</Clearing>
  <MossPath from="row-1" to="detail" />            {/* change `from` and the trail moves */}
</MossGround>
```

- `MossGround`: one per page. `Page` has one. Its default is a low bottom edge and a rise in the right corner.
- `Clearing`: calm ground that cuts moss. `tone="wet"` is a hollow, `tone="fern"` only keeps moss away. `bank` grows moss against its outside; a corner bank also bulges in. `bleed` runs sides off the page. Under 640px it always runs off left and right.
- Depths are for a page 1440px wide. Corners shrink with a narrower page, and every planting is thinner under 640px.
- `MossPath`: only where one thing leads to another. From a `Clearing` it opens out of it; from anything else, that element is trodden wet too.
- Never use moss to show an amount. `HealthMeter` and `StepProgress` are plain solid bars in a `.trough`: `lichen` for progress and safety, `primrose` for risk.
- No moss between two things that are read together, such as a list and its detail side by side. It grows at the foot of the page and in a corner.

**Amount.** At most about a quarter of a 1440x900 screen, on any page but the landing. Every page shows some; a dense dialog has none. Grow it along one or two edges, never as a frame. Figures are noticed first, moss second. Its light, colour and stalks are set in `scene.ts`; do not tune them per page.

**Limits**
- At most 8 clearings, 8 trails and 8 plantings per ground. More are ignored.
- Keep text 40px from a mossy edge, which wanders by up to 32px, and keep moss out of the top 80px behind the header.
- Leave 60px between two hollows or they run together. Never put a wet `Clearing` inside another.
- Positions come from layout, not transforms, so entrance animations are safe. Something that moves without resizing or changing the DOM is not noticed.
- `MossGround` clips what overflows it. Put dialogs beside it or inside; `Modal` is `fixed` and works in both.

**Weak devices.** `data-moss` on the ground says what is drawn: `full`, `lite` (four cores or 4GB, or slow frames) or `flat` (no WebGL, two cores, data saver, or `lite` still too slow). `flat` draws the same shapes as plain SVG. Nothing is drawn at rest, off screen or in a hidden tab. Reduced motion skips every animation.

Headless Chromium has no GPU by default. Launch it with `--use-angle=metal --enable-gpu --ignore-gpu-blocklist` or your screenshots may show the flat ground.

## Non-negotiable conventions (these have caused real bugs)

- **Never ship a stubbed route or plugin** that returns fake success. A route must call the real `lib/` implementation; simulation must actually simulate.
- **No `as any` / `as unknown as X`** to silence types. The only allowed cast is to a named type with a comment explaining why (e.g. validated-JSON → build-param union, re-checked at execution).
- **Plan steps and template params carry base units** (`extraParams.isWei: true` on protocol steps). Forms and the builder hold token units and convert once, with `lib/utils/units.ts`. Never divide or multiply by decimals anywhere else on the way to a transaction.
- **Registries contain only named imports** — never inline plugin object literals.
- **Before deleting any file, grep for importers** (`grep -rn "the-file" --include=*.ts --include=*.tsx`) and fix them in the same change.
- **Adding a new chain requires updating all of:** `lib/plugins/chains/{chain}.ts`, `lib/plugins/chains/index.ts`, `lib/server/rpc.ts`, `lib/simulation/simulate.ts`, `lib/wagmi.ts` (EVM only), `lib/plugins/tokens.ts`. Missing one breaks a different layer silently.
- **Pages render client-side** (wallet-gated pages return `null` until mounted) — the SSR HTML is a shell, so `curl`/grep against a running dev server proves nothing about the UI. Verify rendering in a real browser.

## Scope & guardrails

Verdant is **discretionary** — the user makes every allocation decision. Never build autonomous behavior. **Out of scope (do not build):** Verdant's own vaults, deposits into vaults outside the checked list (SPECS §6.4), LP deposits, NAV accounting, any novel smart contracts (use only audited protocol ABIs — Verdant deploys none), yield discovery or strategy recommendations, autonomous rebalancing, batched atomic cross-chain execution (all steps are sequential), and a mobile app.

Security constraints:
- **Never request, store, or log** private keys or seed phrases, and never hold user funds in a Verdant-controlled address.
- **Simulate before every signature** — a step reaches the sign prompt only after passing the simulation gate, and the next step unlocks only after on-chain confirmation.
- **Sensitive API keys are server-side only** — never exposed to the client bundle (see the server-only boundary above).
