# Architecture review — round 2 (delta)

- **Reviewed:** `docs/02-architecture.md` v2 against my r1 blockers A1–A6 (`reviews/02-arch-review-r1.md`), with the
  architect's changelog `reviews/02-arch-changes-r1.md`.
- **Settled, not reopened:**
  - Node 24 LTS (`.nvmrc` 24, `engines >=24`);
  - no real sample plans for now (R-67 soft, R-68 Should);
  - every r1 ruling.
- **Date:** 2026-12-12.
- **Method:**
  - I read v2 in full and checked each A-item's required change against the text.
  - I scanned the owns lists, the seams table, the layer table, the phase table and every WP's definition of done
    (DoD) for new contradictions.
  - I installed the bumped pins in a scratch workspace outside the repo and ran them under nvm Node 24.18.0, 24.14.1,
    22.17.0 and 20.19.6 (§3).

---

## 1. Verdict: **APPROVED WITH CHANGES**

A1–A6 are fixed in substance. Implementation can start once four small edits land (C1–C4, §4). All four are text
edits to `02-architecture.md`; none reverses a decision, and none needs another review round. The coordinator can check
them off.

- **The Node 24 pins work.**
  - Every claim the architect made for the bumped set reproduces on 24.18.0 (§3).
  - **Correction 1:** pnpm treats better-sqlite3 13.2.0 as a build. This is harmless but noisy.
  - **Correction 2:** on Node 20, loading better-sqlite3 segfaults. Every fresh shell on this machine is Node 20, so A§1.4's
    friendly error message can never print (C1).
- **The re-scheduling introduced two contradictions** (C2, C3). Both are DoDs that need code from a later or parallel
  package.
- **One A6 remainder** (C4). The mount-point list is not exhaustive, and neither was my r1 placeholder table. Phase 3–5
  packages would still have to edit files owned by packages that are already done.

---

## 2. A1–A6 status

| Item | Status | Where in v2 | Residual |
|---|---|---|---|
| **A1** Musts without a home | **Fixed** | `POST /api/library` takes `kind: 'model'` with an existing asset, or returns 404 if it is unknown (A§8.7, tested in A§9.5). Thumbnail rule in A§6.2/A§8.7. `floorShowsPlan` in A§4.1, read by `<Floor/>` (A§7.8) and shown in WP-20's inspector. `ProjectBundle.modelAssets` and `GET /api/models?ids=` in A§6.2/A§8.7/A§7.9. R-68 → WP-04b step 7, Should per the user. R-21 confirm/dismiss → WP-20, using `withSuggestedOpenings()` (WP-01) and `m3-detect`. `WORLD_EXTENT_CM` in A§4.1/A§4.6/A§6.1. `?` overlay → WP-10a. | Its 3D E2E check needs WP-20's UI → C2 |
| **A2** Non-finite data / autosave | **Fixed** | `MIN_WALL_LENGTH_CM`, `droppedWallIds`, `DEGENERATE_WALL` and `OUT_OF_WORLD` (A§4.5–4.6). Finite numbers and world extent in zod (A§6.1). Post-op `safeParse` in dev and E2E builds (A§7.2). `updateGesture` keeps the last valid preview (A§7.3). Error taxonomy, `fatal`, navigation guard and the keepalive note (A§7.4). `PUT /doc` returns 404 (A§8.7). | The op-sequence property test spans three owners → C3 |
| **A3** Detection contract | **Fixed** | Join radius `max(T, 15 cm)` with exact coordinates, plus the 10 cm test (A§5.3). Centre convention normative (A§5 intro, A§5.2, A§5.4, A§9.4). A calibration change cancels the run and clears the proposal with a toast; Accept re-filters; `calibrationAtRun` (A§7.1, A§7.10). Tested in WP-21's DoD. | — |
| **A4** Benchmark metrics | **Fixed** | A§9.4 is normative: sampling, the match rule with `t_g`, FP with the angle test, thickness-OK, corners (≥ 30°; X node = 4, tee = 2; joined via `buildTopology`), opening IoU on centre intervals. Micro-averaged aggregates plus per-plan floors. `TIMING_SET` ≥ 2 at the 4000 px cap, median of 3. A noisy gate that can fail. Metric unit tests (A§9.2). R-67 soft behind `REAL_GATE`. | — |
| **A5** Work breakdown | **Fixed** | `openingFit.ts` in WP-01; WP-10a/b/c; WP-06/07/08 in Phase 2; WP-04a/b; graph and critical path as proposed. | Running WP-20 ∥ WP-30 exposes two E2E DoDs that need WP-20's UI → C2 |
| **A6** File ownership | **Fixed, one remainder** | Complete registries; select dispatcher split; cross-kind actions; placeholders; all routes on day one; `registerTestHook`; sequential transfers; `snapToleranceCm` → WP-07; `twoLayouts` → WP-08; contract-change rule (A§11.3 rule 4). | Mount points not exhaustive → C4 |

---

## 3. Node 24 verification

**Setup.** A scratch pnpm workspace outside the repo: a root, a TS-source package, a server and a web app.
- **Pins:** vitest 5.1.2, jsdom 31.2.0, vite 8.4.2, @vitejs/plugin-react 6.3.1, typescript 5.9.3, tsx 4.23.15, @types/node
  24.19.5, fastify 5.12.9, @fastify/static 11.0.0, @fastify/multipart 10.1.10, better-sqlite3 13.2.0,
  @types/better-sqlite3 9.6.0, zod 4.6.7, immer 11.2.14, fast-check 4.11.0, react 19.3.1, @testing-library/react
  16.3.3 (+ dom 10.4.2, user-event 14.6.15).
- **Root config** as in A§1.4: `engines >=24`, `onlyBuiltDependencies: ["esbuild"]`, pnpm 10.26.1.

| Check | 24.18.0 | 24.14.1 | 22.17.0 | 20.19.6 (nvm default) |
|---|---|---|---|---|
| `pnpm install` | ✓, but warns "Ignored build scripts: better-sqlite3" | not run | not run | ✓ with a one-line `WARN Unsupported engine`, exit 0: root `engines` doesn't stop it |
| better-sqlite3 loads; `sqlite_version()` | ✓ 3.54.1 | ✓ | ✓ | **exit 139 (SIGSEGV)**, even inside `try/catch` |
| tsx server: Fastify + @fastify/static + JSON1 `json_each` over a document | ✓ | not run | not run | not run |
| Vitest 5 `projects` (3 projects, 7 tests); details below this table | ✓ 7/7 | ✓ 7/7 | ✓ 7/7 | **server project: "Worker exited unexpectedly with signal SIGSEGV"** |
| `tsc`, server and web; details below this table | ✓ | not run | not run | not run |
| pdf.js 5.7.284: `build/pdf.mjs` / `legacy/build/pdf.mjs` | FAIL `DOMMatrix is not defined` / OK (with the optional `@napi-rs/canvas`), as A§1.1 says | not run | not run | not run |

**What the Vitest projects covered.**
- fast-check and immer patches;
- Fastify `inject` for static files and for a multipart upload with `meta` first, built via `FormData → Response`;
- a jsdom-docblock component test with Testing Library and user-event;
- the web project's default environment being `node`.

**What `tsc` covered.**
- Server, with @types/better-sqlite3 9.6.0: `Statement<[string], Row>`, `transaction`, `backup`, `pragma`.
- Web: DOM + WebWorker libs, `react-jsx`.

**Registry engines.**

| Package | `engines.node` |
|---|---|
| vitest 5.1.2 | `^22.12.0 \|\| ^24.0.0 \|\| >=26` |
| jsdom 31.2.0 | `^22.22.2 \|\| ^24.15.0 \|\| >=26`. Only declarative: 24.14.1 passed. |
| better-sqlite3 13.2.0 | `>=22` |
| pdfjs-dist 5.7.284 | `>=22.13.0 \|\| >=24` |

**better-sqlite3 13.2.0 as a "build".**
- The package has no `install` script and sets `gypfile: false`. But it ships `binding.gyp`, so pnpm 10 treats it as a
  build and prints the "approve-builds" hint on every install.
- I approved the build in a separate scratch project, with the side-effects cache off:
  - the implicit `node-gyp rebuild` only touches stamp files, because the gyp targets need `--force_build=1`;
  - the binary still loads from `prebuilds/darwin-arm64.node`.

  So approving is harmless.
- `ignoredBuiltDependencies: [better-sqlite3]` in `pnpm-workspace.yaml` removes the warning (verified on a clean
  install), so agents won't chase it.

**The agent shell is Node 20.**
- A plain shell on this machine resolves `node` and `pnpm` to `~/.nvm/versions/node/v20.19.6`, because the nvm default
  is 20.
- An agent's Bash calls don't keep shell state between calls. So every call that drops the `source ~/.nvm/nvm.sh &&
  nvm use` prefix runs Node 20:
  - `pnpm install` prints one `Unsupported engine` warning among its output and succeeds;
  - the server and its tests then die with SIGSEGV instead of printing the A§1.4 message.

This is C1.

---

## 4. Required edits (small; no re-review)

### C1. Check the Node version before better-sqlite3 loads (A§1.1, A§1.4, A§9.8, WP-00)
**Problem.**
- A§1.4 promises: "If loading the native module fails at server start, the server prints … and exits 1."
- On Node 20 the load is a SIGSEGV, not an exception, so that message can never print.
- `pnpm test` fails with an opaque worker crash, and `pnpm install` only prints a one-line engine warning and
  succeeds.
- Node 20 is the default in every fresh shell here. An agent that sees a segfault in a native module is likely to
  improvise, for example by changing the pin.

**Required.**
- **Server entry points.** In `apps/server/src/main.ts` and `apps/server/scripts/dump-fixture.ts`, check that
  `process.versions.node` has major ≥ 24 **before** better-sqlite3 is evaluated.
  - Either make a dependency-free `nodeGuard.ts` the first import, or `import()` the app dynamically after the check.
  - On failure, print `Node 24 required (found vX). Run "source ~/.nvm/nvm.sh && nvm use" in the repo root.` and exit 1.
  - Keep the existing `try/catch` message for other load errors.
- **Tests.** Put the same check at the top of the root `vitest.config.ts`, throwing with the same text, so `pnpm test`
  fails fast.
- **pnpm config.**
  - Add `ignoredBuiltDependencies: [better-sqlite3]` next to `onlyBuiltDependencies`.
  - In A§1.1, A§1.4 and A§9.8, change "no install script" to: "ships `binding.gyp`; pnpm lists it as an ignored build;
    this is expected; never approve it".
- **WP-00 DoD.** Run `nvm exec 20 pnpm test` once and see the guard message.
- **Optional, and within the user's Node 24 decision:**
  - set `engine-strict=true` in `.npmrc`. The reason given for keeping it off no longer holds: pdfjs-dist 5.7.284
    declares `>=22.13.0 || >=24`.
  - set `engines` to `>=24.15` to match jsdom's declared range.

### C2. Two E2E gates need UI from a later package (A§9.6; WP-11 and WP-10c DoD)
**Problem.**
- `m4-split-sync` belongs to WP-11 (Phase 2). It asserts "edit wall in 2D → 3D updates" and "floor toggle plan ↔
  colour". Wall editing and the toggle both come from WP-20 (Phase 4).
- The knock-on effect:
  1. WP-11 can't be done before WP-20.
  2. WP-30 needs WP-11, so WP-30 can't be done before WP-20 either.
  3. The WP-20 ∥ WP-30 parallelism, and with it the critical path, quietly depends on WP-20.
- This is new with the A5 re-scheduling: v1 ran WP-20 before WP-30.
- `m1-unhappy-load` (WP-10c, Phase 3) asserts "walls still editable", and editing is WP-20's too.

**Required.**
- `m4-split-sync`: drive both changes without WP-20's UI. Either:
  - register a mutating test hook from WP-11's own `testing/view3dHooks.ts`, e.g. `__hvm.applyOp(…)` via
    `store.execute`; or
  - seed the document via `PUT /doc`.
- Keep the UI round-trip ("drag a wall in 2D → 3D updates"; "toggle the floor in the inspector") in WP-20's
  `m2-trace-apartment`.
- `m1-unhappy-load`: assert "walls still render and the wall tool is enabled".

### C3. The op-sequence property test spans three owners (A§9.2 *domain/ops*; WP-06, WP-08 and WP-10c DoD)
**Problem.**
- The *domain/ops (A2, WP-06)* row puts these into WP-06's random sequences:
  - items and layouts ops, which belong to WP-08 and run in parallel;
  - **rescale with extreme k**, which belongs to WP-10c (Phase 3).
- It also lists "rescale deleting tiny walls and refusing OUT_OF_WORLD" as WP-06 examples.
- In Phase 2 those functions are WP-00 stubs that throw a plain `Error`. WP-06 can then meet its DoD only by writing
  other packages' ops, or by quietly narrowing the test. Narrowing would drop rescale, the riskiest op.

**Required.**
- **WP-06:** sequences over its own ops only: walls, openings, `acceptDetection`, `updateSettings`.
- **WP-08 and WP-10c:** each adds the same invariant for its own ops, in its own test files, reusing
  `testing/opArbitraries.ts`.
- **Move** the rescale examples and the extreme-k property to the *calibration* row (WP-10c).
- **Optional:** one mixed all-ops sequence test in WP-10c, the last package to provide domain ops.

### C4. Finish the seam list (A§7.0 seams table; WP-00, WP-10b, WP-11)
**Problem.** The "Mount points" row lists five seams. Each missing one below forces an edit to a file owned by another
package, usually one that is already done (A§11.3 rule 3). That is the situation A6 set out to remove.

**Required.** WP-00 stubs each of these; the owner fills it; the caller mounts or calls the stub from the start.

| Seam | Filled by | Mounted / called by |
|---|---|---|
| Items and Library panels (`panels/items/**`, `panels/library/**`) | WP-30 | WP-10b (`WorkspaceScreen`) |
| `plan2d/dropItem.ts`, the 2D drop for R-33 (also missing from the A§7.0 tree) | WP-30 | WP-10b (`PlanView`) |
| `DetectionDialog`, `ProposalReview`, `LowConfidenceChip`, a "Detect walls" entry and the stale-proposal subscription | WP-21 | WP-10b; action registry |
| `ImportPlanFlow`, `RecalibrateDialog`, and the "Import plan" and "Recalibrate" entries | WP-10c | WP-10b; action registry |
| GLB import entry (`openGlbImport()`) and the "model bounds changed" badge | WP-41 | WP-30's library panel and `PlacementInspector` |
| `ModelItems`, `MissingModelBoxes` (WP-41); `picking`, `floorDrag`, `WalkRig` (WP-50) | WP-41 / WP-50 | WP-11 (`SceneRoot`, `CameraRig`). "Plain boxes until WP-41" must be the `ModelItems` stub's behaviour; otherwise WP-41 has to edit WP-11's `ProceduralItems`. |
| `export/download.ts` | **WP-11**, its first user (3D PNG, Phase 2), not WP-40 | WP-40 uses it |
| `workers/rasterPrepare.ts` | WP-10c | WP-10b's `raster.worker.ts` imports the stub |

---

## 5. Non-blocking notes

1. A§8.2 still says JSON1 was "verified working with better-sqlite3 12.9 (SQLite 3.53)". It is now 13.2.0 with SQLite
   3.54.1, verified in §3.
2. **Main-thread detection import.**
   - A§3.1 says `apps/web` imports `detection` "pipeline only, inside the worker".
   - A§7.10 runs `filterAgainstExisting` on the main thread at Accept.
   - Allow that one main-thread import; it is pure and tree-shakes.
3. **`itemRotate` ownership.**
   - WP-30's owns list says `itemDrag` and `itemRotate` "both transfer to WP-40 … — `itemRotate` stays".
   - A§11.3 rule 2 transfers only `itemDrag`.
   - Fix the wording.
4. **Owns globs overlap.**
   - WP-10b's `workspace/**` takes in:
     - `RecalibrateDialog.tsx` (WP-10c);
     - `slots/warningCount.tsx` (WP-40);
     - `LayoutSwitcher.tsx` (WP-42);
     - the frozen `statusSlots.ts`.
   - WP-10a's `editor/keyboard/**` takes in the frozen `shortcuts.ts`.
   - List exceptions, as WP-11's owns list does.
5. **Zero-length chain click.**
   - A§9.2 *walls edit* expects "zero-length chain click → `DEGENERATE_WALL`".
   - But a chain click goes through `addWalls`, which drops the wall into `droppedWallIds` (A§4.5).
   - Say that the tool validates first, or test the drop.
6. **Detection smoke threshold.**
   - A§9.2 says each smoke plan passes recall ≥ 0.9.
   - A§9.4 says the smoke uses the per-plan floors (recall ≥ 0.80).
   - Pick one.
7. **Other 4xx in autosave.** The error taxonomy should say that other 4xx responses (415, 421) behave like 400.
8. **`toAcceptInput` has no stated file.** It computes the length-weighted median; put it in WP-21's `detection/`.
9. **Browser back/forward.** Navigating out of the workspace that way must also pass through `navigationGuard`. Say who
   wires it, e.g. WP-03's router calls the guard that WP-10a exports.

---

## 6. Coordinator actions

1. Apply C1–C4 to `02-architecture.md`; no further review round is needed. Fold in §5 at will.
2. Optional, one question to the user: "May I set nvm's default to Node 24 on this machine (`nvm alias default 24`)?"
   - This removes the Node 20 trap at its root.
   - C1 is still worth doing, because it protects any other shell.
