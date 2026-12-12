# Implementation agent protocol

Every implementation agent (one per work package, "WP") follows this protocol. The architecture
(`docs/02-architecture.md`, "A§") and plan (`docs/01-plan.md`) are authoritative; this file only
defines how agents work together.

## Branching
- The integration branch is `apartment-furniture-plann-c40251fc` (called "main" in A§11.3). Never touch
  the repository's real `main` branch.
- You run in your own git worktree, created from the integration branch's latest commit. Before starting,
  run `git log --oneline -5` and confirm that the commits your WP depends on are present (see A§11.1).
  If they are missing, run `git merge apartment-furniture-plann-c40251fc` in your worktree.
- Commit your work on your worktree's branch in small, logical commits. Message format: `WP-xx: <what>`.
  End every commit message with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Do NOT merge into the integration branch yourself; the coordinator merges.

## Commands
Every shell command that runs Node/pnpm must be prefixed:

    source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && <cmd>

(The default shell Node is 20, which crashes better-sqlite3 13.) If `source ~/.nvm/nvm.sh` is refused in your
sandbox, prefix commands with `PATH="$HOME/.nvm/versions/node/v24.18.0/bin:$PATH"` instead. Use `pnpm install` (offline-first is
fine). Run `pnpm typecheck`, `pnpm lint`, `pnpm test` before declaring done; plus your WP's Playwright
specs via `pnpm e2e -- <spec>` when it has any. Playwright browsers: `pnpm exec playwright install chromium`
if missing.

## Ownership
- Write only inside your WP's **owns** list (A§11.2). Registries/barrels/mount points are frozen after WP-00.
- If you genuinely need a change in a file you don't own, or in a contract (A§4–A§6), do NOT make it. Work around it
  with a local adapter if possible and list it under "Wiring requests" / "Contract change requests"
  in your hand-off note. The coordinator decides.
- No new dependency outside A§1 unless unavoidable; if so, justify it in the hand-off.

## Quality bar
- Your WP's DoD (A§11.2) must be met: tests written and green. Happy paths must work end to end; cover
  the unhappy paths named in the plan/architecture for your area.
- Common sense over ceremony: readable code, small modules, no dead abstractions, no commented-out code.
- Don't weaken tests or thresholds to get green. If a gate is unreachable, say so with numbers.

## Hand-off
When done, write `docs/handoffs/WP-xx.md` (commit it too), containing:
1. what was built (files and key functions);
2. DoD checklist with pass/fail and command output summary;
3. deviations from the architecture and why;
4. wiring requests / contract change requests;
5. known issues / TODOs for later WPs;
6. spike results if your WP owns a spike.

Then reply to the coordinator with: branch name, final commit SHA, and a 10-line or shorter summary.

## Ports (parallel agents)
Several agents run at once. Never use the default ports for anything you start:
- E2E: set `HVM_E2E_PORT` to your assigned port (e.g. `HVM_E2E_PORT=5211 pnpm e2e -- specs/...`).
- `pnpm dev` manual checks: run the server with `HVM_PORT=<assigned+100>` and Vite with `--port <assigned+200>`, or
  prefer E2E/inject tests instead. Always stop processes you start.
