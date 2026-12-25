# CLAUDE.md

Verdant is a discretionary multi-chain DeFi portfolio manager (Next.js 14 App Router, TypeScript). The user makes every allocation decision. Verdant builds, simulates and orders the transactions, and the user signs each one. `SPECS.md` says what the product must and must not do.

Run every command from `frontend/`. The package manager is `bun`.

```bash
bun run dev
bun run lint && bun run check && bun run typecheck && bun run test && bun run build   # what CI runs
bun run check:fix                       # format and sort imports
bun run test path/to/file.test.ts       # one file. Never `bun test`: it skips the Vitest config
```

## Rules

- **Design out nuance.** Before you add a special case, a gotcha comment or a warning in this file, look for a type, a name, a structure, a lint rule or a test that makes it unnecessary. If you still need it, say in the PR which designs you tried and why each one fails.
- **Comments are the exception.** Keep one only for a quirk of an outside service, chain or library, or for a public contract that types cannot express, such as units. Run pstack's `no-comments` before you open a PR.
- **No fake success.** A route calls the real implementation, and a simulation really simulates.
- **Simulate before every signature.** The next step unlocks only after on-chain confirmation.
- **Never request, store or log** private keys or seed phrases. Never hold user funds.
- **Do not build** vaults or contracts of our own, autonomous actions, yield recommendations, or batched cross-chain execution. The full list is in `SPECS.md`.
- **Check the UI in a real browser.** Pages render on the client, so `curl` shows only a shell.

`lib/__tests__/architecture.test.ts` and `.eslintrc.json` enforce the module boundaries. When you find a rule that a check could hold, add it there and not here.

## How it fits together

`hooks/` → `app/api/**/route.ts` → `lib/`. Keys are read only on the server, through `lib/server/env.ts`. Routes validate input with `lib/validation` and limit rates with `lib/server/rateLimit.ts`. Tests mock `server-only` and all network calls.

**Plugins** (`lib/plugins/`). Each chain, protocol, bridge and swap aggregator implements an interface in `types/` and has one line in its registry.
- A protocol or bridge that cannot finish the job sets `unavailableReason` and is not offered.
- Across returns the deposit's calldata. Use it only if it is byte for byte the deposit Verdant expects.
- Throw `BuildRefusal` for a reason the user should read. Other errors stay on the server.
- Verdant never vouches for a vault. `vault/VaultFacts` shows its record and links wherever a vault is chosen, and only a deposit that would not go through is refused. Never call a vault safe or checked, and never score or hide one for risk.
- Listed vaults share `protocols/erc4626.ts`. To offer another, add it to `constants/vaults.ts`. Nothing may block a withdrawal.
- Name a position's venue with `getVenueName`, so a vault shows its own name.
- A new chain also needs `lib/server/rpc.ts`, `lib/simulation/simulate.ts`, `constants/tokens.ts` and, for EVM, `lib/wagmi.ts`.

**Sequencer** (`lib/sequencer/`). A `SequencePlan` is a graph of steps. `engine.ts` owns step state, so put new state logic there and not in pages. Amounts in a plan are base units, and forms convert once with `lib/utils/units.ts`. A step after a bridge spends at most what the bridge delivers (`withDeliveredAmount`). Never move a `signing` step back without proof that nothing was sent (`recoverStep`).

**Two ways to make a plan.** `components/sequence/` fills in a template. `components/sequenceBuilder/` is the freeform canvas, with its logic in `lib/sequenceBuilder/`.

**Database.** Repositories in `lib/data/` own every query. The SQL in `supabase/migrations/` is what gets applied, and `lib/db/schema.ts` mirrors it. Never run `db:migrate` or `db:push` against the existing database.

**Positions.** `PositionsProvider` makes the page's one `/api/positions` request. Mount it above anything that calls `usePositions()`.

**Demo mode.** `NEXT_PUBLIC_DEMO_MODE` is fixed at build time. Each hook picks its demo or live version once, when the module loads. A demo version never reaches a wallet, and `ui/TxLink` renders every transaction hash. `docs/demo-runbook.md` covers presenting it.

## Design system ("Understory")
The page is a forest floor. Content sits on calm ground, some of it pressed in as hollows, and living moss grows along one or two edges. Dark only.

**Colour.** `tailwind.config.ts` holds every colour, exported as `palette`. Components use the class names, CSS uses `theme()`, WebGL and RainbowKit read `palette`. Never write a hex in a stylesheet either.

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
- Ground: `ui/Clearing`, `ui/Modal` (`md|2xl`, `subtitle`, `footer`). A dialog is already a hollow, so no panels in it.
- Content: `Figure` (inside a `<dl>`, `owed` for debt and cost), `Row` (an `<li>`), `HealthMeter` and `HealthFactor`, `Badge`, `FilterChip`, `TxLink`, `Spinner`.
- Trouble: `WarningBanner` (`warning` for a risk, `error` for a failure), `FieldError`.


### Moss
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
