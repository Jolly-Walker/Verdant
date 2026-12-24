# CLAUDE.md

The application and all its tooling live in **`frontend/`**. Read [`frontend/CLAUDE.md`](frontend/CLAUDE.md) before you change anything, and run every command from there.

## pstack

`.claude/settings.json` enables the [pstack](https://github.com/cursor/plugins/tree/main/pstack) plugin for this repo. Start rigorous work with `/pstack:poteto-mode <task>`; `/pstack:poteto-help` finds the right skill. Where pstack's playbooks disagree with this repo, these rules win, and they go in the brief of any agent a playbook spawns:

- **Merge PRs with a merge commit** (`gh pr merge --merge`). The Shipping playbook's `--squash` does not apply here.
- **"Trunk" is `main` for all work**, UI and design-system work included: branch from `main` and open the PR with `--base main`.
- **`cursor-team-kit` is not available in Claude Code.** For `/deslop` use `/simplify`; for `control-ui` drive the running app in a real browser.
- **Run `no-comments` before you open a PR**, and follow "Design out nuance" in `frontend/CLAUDE.md`.
- **Delete a branch once it is merged into `main`**, on GitHub and locally, with its worktree. First check that it has no commits missing from `main` (`git rev-list --count origin/main..<branch>` prints 0), no uncommitted files, and no session still using it.
