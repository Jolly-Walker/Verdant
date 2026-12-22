# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

The entire application and all tooling live in **`frontend/`** — `cd frontend` and run every command from there (package manager is `bun`; `bun run dev` / `build` / `test` / `typecheck` / `check`).

**Read `frontend/CLAUDE.md`** — it holds the full guidance: architecture (plugin registries, the transaction sequencer, server-only boundary, data layer, demo mode, design system) and the non-negotiable conventions that have caused real bugs when ignored. `frontend/SPECS.md` is the product/architecture source of truth.

Apart from the pstack setup below, nothing else at the repo root matters for development (`review.sh` / `review_comments.txt` are scratch files).

## pstack

`.claude/settings.json` enables the [pstack](https://github.com/cursor/plugins/tree/main/pstack) plugin for this repo. Start rigorous work with `/pstack:poteto-mode <task>`; `/pstack:poteto-help` finds the right skill. Where pstack's playbooks disagree with this repo, these rules win, and they go in the brief of any agent a playbook spawns:

- **Merge PRs with a merge commit** (`gh pr merge --merge`). The Shipping playbook's `--squash` does not apply here.
- **"Trunk" is `design` for UI and design-system work**, not GitHub's default `main`: branch from `design` and open the PR with `--base design`.
- **`cursor-team-kit` is not available in Claude Code.** For `/deslop` use `/simplify`; for `control-ui` drive the running app in a real browser.
