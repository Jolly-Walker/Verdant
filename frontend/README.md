# Verdant

A discretionary multi-chain DeFi portfolio manager. See every position, build a sequence of moves, see its cost, and sign each step yourself.

```bash
bun install
cp .env.example .env.local     # fill in the keys
bun run dev                    # http://localhost:3000
```

To run it with sample data and no keys or wallet:

```bash
NEXT_PUBLIC_DEMO_MODE=true bun run dev
```

- `SPECS.md`: what the product must and must not do
- `CLAUDE.md`: how the code fits together, and the rules for changing it
- `docs/demo-runbook.md`: presenting the demo
