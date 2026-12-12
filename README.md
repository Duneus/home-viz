# Home Viz Maker

A local-only web app for planning furniture placement in an apartment: import a floor plan, calibrate the
scale, detect or draw walls, furnish the rooms, compare layouts, and look at the result in 3D. Everything runs on
your machine (no cloud, no CDN requests); data lives in `data/` (SQLite + plain files).

Docs: [brief](docs/00-brief.md), [product plan](docs/01-plan.md), [architecture](docs/02-architecture.md),
[agent protocol](docs/03-agent-protocol.md), [hand-off notes](docs/handoffs/).

## Requirements

- **Node 24** (`.nvmrc`), pnpm 10 (`packageManager` pins 10.26.1).
- better-sqlite3 13 loads a prebuilt N-API binary shipped inside the npm package, so nothing compiles. pnpm lists
  it as an ignored build (`ignoredBuiltDependencies` in `pnpm-workspace.yaml`): this is expected, never approve it.
- On Node 20 better-sqlite3 segfaults instead of throwing, so the server, the fixture dump script and the root
  Vitest config check the Node version first and stop with a clear message.

## Commands

Every Node/pnpm command runs under Node 24. Shell state does not persist between agent calls, so prefix each one
(the machine's nvm default is Node 20 and is deliberately left alone):

```sh
source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && <cmd>
```

| Command (`<cmd>`) | Does |
|---|---|
| `pnpm install` | Installs. Nothing compiles. Prints a cyclic-workspace warning (domain test helpers use `@hvm/shared`, see the WP-00 hand-off); it is harmless. |
| `pnpm dev` | Vite on <http://127.0.0.1:5173> (open this) and Fastify on `127.0.0.1:5174`; `/api` is proxied. |
| `pnpm start` | Builds the web app, then one process serving web + API on <http://127.0.0.1:5174>. |
| `pnpm typecheck` | `tsc -p` in every package (parallel) plus the root configs. |
| `pnpm lint` | `biome check .`: lint, format check and the import-boundary rules. |
| `pnpm format` | `biome check --write .` |
| `pnpm test` | All Vitest projects (domain, detection, shared, server, web). |
| `pnpm test --project domain` | One project. Write the flag **without** a `--` separator: Vitest ignores everything after it. |
| `pnpm test:watch` | Vitest watch mode. |
| `pnpm bench` | Detection accuracy gates (WP-04a). |
| `pnpm e2e:install` | `playwright install chromium` (once; add `webkit firefox` for the smoke project). |
| `pnpm e2e` | Builds the web app, runs the Chromium E2E specs (everything except `@perf` and `@smoke`). |
| `pnpm e2e -- specs/m2-trace-apartment.spec.ts` | One spec (the `--` is optional here). |
| `pnpm e2e:smoke` / `pnpm e2e:perf` | WebKit + Firefox `@smoke` specs / headed GPU `@perf` spec. |
| `pnpm verify` | typecheck, lint, test, bench, e2e: the hand-off gate. |
| `pnpm synth:dump` / `pnpm fixture:dump -- --project <id> --name <name> --tags clean` | Detection fixture tools (see `samples/plans/README.md`). |

Property tests run 100 cases by default; `FC_RUNS=1000 pnpm test` runs deeper.

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `HVM_PORT` | `5174` | Fastify port, always bound to `127.0.0.1` |
| `HVM_DATA_DIR` | `<repo>/data` | Data directory |
| `HVM_SERVE_WEB` | unset | `1` serves `apps/web/dist` (used by `pnpm start` and E2E) |
| `HVM_LOG_LEVEL` | `info` | pino level |
| `HVM_BENCH_TIME_FACTOR` | `1` | Multiplies the detection bench time budget on slower machines |

## Layout

```
packages/domain      pure TS: model, geometry, ops, arrangement, calibration, items, GLB math, exports
packages/detection   pure TS image pipeline, synthetic generator, metrics (+ Node-only tools/)
packages/shared      client-server contract: zod schemas, DTOs, routes, file sniffing
apps/server          Fastify + SQLite + file store
apps/web             React UI, 2D editor (Canvas2D), 3D view (r3f), workers
e2e                  Playwright specs and fixtures (@hvm/e2e)
```

Packages ship TypeScript source (`exports` point at `src/`): there is no build step for libraries. Import
boundaries are enforced by pnpm strictness, per-package `lib`/`types` and Biome `noRestrictedImports`
(architecture A§3).
