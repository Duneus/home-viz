# Architecture changes — round 1 (v1 → v2)

Responds to `02-arch-review-r1.md`. Section references (A§x) are to `02-architecture.md` **v2**.
Two user decisions override the review: **Node 24 LTS**, and **no real sample plans for now**.

## User decisions

| Decision | Applied in |
|---|---|
| **Node 24 LTS.** `.nvmrc` = `24`, `engines.node` = `>=24`; every pin re-verified on Node 24.18 in scratch projects (server smoke: fastify + multipart + static + better-sqlite3 with JSON1; Vitest workspace projects with TS-source packages; jsdom component test; `tsc`; `vite build`). | A§0 (runtime row), A§1 (pins table, notes), A§1.4 (`.nvmrc`, engines, `nvm use`, native-load message), A§9.8 (commands), A§10.4 (`@types/node` 24), A§12 (risks) |
| Bumps, each verified on Node 24: Vitest 4 → **5.1.2**, jsdom 27 → **31.2.0**, @fastify/static 9 → **11.0.0**, better-sqlite3 12.9.0 → **13.2.0** (N-API; prebuilt binaries ship inside the package, so no install script and no compile), @types/better-sqlite3 → 9.6.0, @types/node → 24.x. Everything else unchanged (TS 5.9, Vite 8, React 19.3 capped by r3f, three 0.187, zod 4.6, etc.). | A§1, A§1.4, A§9.1 |
| **pdf.js rule kept:** `pdfjs-dist` main build fails to import on Node 24 (`DOMMatrix is not defined`), so Vitest never imports it; the error mapping is tested with fake error objects. | A§1 (note), A§9.7, A§12 |
| **No real plans.** R-67 stays a **soft, reported-only** gate (`REAL_GATE: 'soft'` flag, one-line switch to hard later); R-68 stays **Should**; `samples/plans/` + README + dump script kept. | A§5.4 (README), A§9.4 (gates table), A§9.7, A§11.2 (WP-04a/04b), A§12 |

The review's Node-20 conditions (§10 ruling, engines range, 12.9.0 pin) are superseded by the above.

## Blockers

### A1 — Musts without a home; Phase-1 API holes

| Item | Change | Sections |
|---|---|---|
| R-34 save any placement to library | `POST /api/library` accepts `kind: 'model'` with an existing `modelAssetId` (404 if unknown); `LibraryItemInput` type | A§6 (`LibraryItemInput`), A§8.7, A§9.5, A§9.6 (`m7-glb`), WP-30 |
| Library thumbnails | Rule on `LibraryItemDto.thumbnailUrl` and in the API section: catalog/box → `null` (UI draws glyph from `buildParts`), model → `thumbs/model-<assetId>.png` | A§6, A§8.7 |
| R-53 floor toggle | `ProjectSettings.floorShowsPlan` (default true, undoable); `<Floor/>` reads it; WP-20 settings inspector shows it | A§4.1, A§7.8, A§9.6 (`m4`), WP-11, WP-20 |
| Model assets on load | `ProjectBundle.modelAssets`; `GET /api/models?ids=…`; store fills `modelAssets` from the bundle | A§6, A§7.1, A§7.9, A§8.7, A§9.5, WP-02 |
| R-68 owner | WP-04b step 7 (band pairing), after R-18 passes; mandatory only if tagged real samples appear (none now) | A§9.4, A§11.2 (WP-04b), A§12 |
| R-21 confirm/dismiss UI | Owned by WP-20 (`OpeningInspector`), tested with `fixtureDoc.withSuggestedOpenings()` and in `m3-detect` | A§7.0 (seams table), A§9.6, WP-20 |
| World extent | `WORLD_EXTENT_CM = 100_000` in `limits.ts`; zod and ops enforce it (`OUT_OF_WORLD`) | A§4 conventions, A§4.1 limits, A§6.1 |
| `?` overlay | `editor/keyboard/ShortcutOverlay.tsx`, owned by WP-10a | A§7.0, A§7.5, WP-10a |

### A2 — Degenerate/non-finite data; autosave taxonomy

| Item | Change | Sections |
|---|---|---|
| Minimum wall length | `MIN_WALL_LENGTH_CM = 1`; `addWalls`/`acceptDetection` skip → `StructureReport.droppedWallIds`; `rescaleDocument` deletes and reports; edit ops throw `DEGENERATE_WALL`; geometry skips sub-floor walls, never returns non-finite numbers | A§4 conventions, A§4.1, A§4.4, A§4.5, A§4.6 |
| zod finiteness and extent | every number `.finite()`, coordinates within `±WORLD_EXTENT_CM`, walls ≥ 1 cm; recalibration that leaves the world is refused | A§6.1, A§4.6 |
| Property test | random op sequences (incl. degenerate inputs) always pass `ProjectDocSchema.parse` with finite geometry — WP-06 | A§9.2 (*domain/ops*), WP-06 DoD |
| Dev/test validation | `execute` runs `ProjectDocSchema.safeParse` after every op when `DEV` or `VITE_HVM_CHECKS=1` (E2E build) | A§7.2, A§9.6 |
| Gesture errors | `updateGesture` catches `DomainError`, keeps last valid preview | A§7.3 |
| Autosave taxonomy | retry network/timeout/5xx (incl. proxy 502/504); 400/413/422 no auto-retry + persistent error + Copy diagnostics, retry on next change; 404 → "This project no longer exists", stop; in-app navigation guard (`flushNow`, confirm on failure); keepalive 64 KB note | A§7.4 (table + `SaveState.fatal`), A§8.7 (PUT 404), A§9.2 (*web/autosave*), A§9.6 (`m1-autosave`) |

### A3 — Detection contract ambiguities

| Item | Change | Sections |
|---|---|---|
| R-20 join radius | `filterAgainstExisting` snaps surviving endpoints within `max(T, 15 cm)` exactly onto existing endpoints (node) or projections (tee); existing walls never move; 10 cm gap test | A§5.2, A§9.2 (*detection/additive*), WP-04b DoD |
| `offsetCm` | One convention everywhere: centre-line distance from `a` to the opening **centre** (`Opening`, `SuggestedOpening`, `GroundTruthFile`, dump script, metrics) | A§4.1, A§5 (convention note), A§5.2, A§5.4, A§9.4 |
| Stale proposals | Decided: any `doc.calibration` change (incl. undo/redo) cancels a running detection and clears a proposal, with a toast; Accept re-runs `filterAgainstExisting` on the current doc; `DetectionProposal.calibrationAtRun` | A§7.1, A§7.10, A§9.2 (*web/detection host*), WP-21 DoD |

### A4 — Benchmark metrics

A§9.4 rewritten as normative: 2 cm sampling incl. ends; match = distance ≤ `max(5 cm, t_g/2)` and ≤ 10°, nearest
wins; recall, FP (same rule), thickness-OK, corners (≥ 30° adjacent pairs, X = 4, joined via `buildTopology` within
`max(15 cm, t_max)`), opening IoU ≥ 0.5 reported; micro-averaged aggregates (0.90 / 0.10 / 0.90 / 0.85) **and**
per-plan floors (not failed, recall ≥ 0.80, FP ≤ 0.20), both printed; `TIMING_SET` with ≥ 2 plans at the 4000 px cap,
median of 3 runs; non-vacuous noisy gate (no throw, ≤ 10 s, failed ⇒ suggestions incl. `draw-manually`). Metric unit
tests on hand-made cases. Sections: A§5.3 (`TIMING_SET`), A§9.2 (*detection/bench metrics*), A§9.4, WP-04a DoD.

### A5 — Work breakdown

| Item | Change | Sections |
|---|---|---|
| Inversion | `refitOpenings`/`fitOpening` moved to WP-01 as `walls/openingFit.ts` | A§4.4, WP-01 |
| WP-10 split | WP-10a store core (Phase 1), WP-10b plan view + chrome (Phase 2, spike S1), WP-10c import + calibration (Phase 3) | A§11.1, A§11.2, A§12 (S1/S4 owners) |
| Domain packages earlier | New Phase-2 WP-06 (structure ops + A2 property test), WP-07 (arrange/export/walk + `tolerance.ts`), WP-08 (items/layouts + `twoLayouts`) | A§11.1, A§11.2 |
| WP-04 split | WP-04a synth/GT/metrics/bench with a trivial detector; WP-04b stages/pipeline/additive/tuning/R-68 | A§11.1, A§11.2 |
| Parallel UI | WP-20 ∥ WP-30 after WP-10c | A§11.1 |
| Graph | redrawn per the review; critical path 00 → 03 → 10b → 10c → 30 → 40 → 50 → 60 | A§11.1 |

### A6 — File ownership and seams

| Item | Change | Sections |
|---|---|---|
| Registries pre-filled by WP-00 | tools, actions + shortcuts, layers (one file per layer, fixed order, owners tabled), inspector sections, export-menu items, status-bar slots, test hooks — owners fill stub files only | A§7.0 (seams table), A§7.6 (layer table), WP-00 |
| Select tool | `select.ts` dispatcher (WP-10b) → `selectStructure.ts` (WP-20) / `selectItems.ts` (WP-30) | A§7.0, A§7.5 |
| Cross-kind actions | dispatch on `selection.kind` to `actions/structure.ts` / `actions/items.ts` | A§7.0 |
| Placeholders | `View3D`, `dropItem.ts` (WP-30, mounted by WP-11), `LayoutSwitcher`, `CompareView`, `ExportMenu` item registry, `WarningsPanel`, status slots; all routes incl. `?compare=` from day one | A§7.0, WP-03, WP-10b |
| Test hooks | `registerTestHook(name, fn)`, one hooks file per owner | A§7.13, A§7.0 |
| Ownership changes | `StepTabs` → WP-10b; `itemDrag.ts` and `measure.ts` transfer to WP-40 at Phase 5; `snapToleranceCm` → WP-07; `twoLayouts` → WP-08; Home drop-zone wiring → WP-10c | A§11.2, A§11.3 |
| Contract-change rule | own small commit on `main`, coordinator-approved, branches rebase | A§11.3 rule 4, A§10.5 |

## Non-blocking items taken

| Review ref | Change | Sections |
|---|---|---|
| §5.1 | `NO_ROOM`; `moveWalls` tee re-projection; length-weighted median thickness in `toAcceptInput`; closed `DomainError` code list; reports hold ids/primitives only | A§4 conventions, A§4.5, A§5.2 |
| §5.2 | convex/positive-area blockers and finiteness invariants; widened generators; `WallNode.point` = first member; cap-step limitation documented; `WeakMap` cache | A§4.4, A§9.2 |
| §5.3 / sugg. 3–4 | merge rules; actions ignored during gestures (R folds in); per-segment wall chain; symmetric drag warnings; prune hover/overlay on undo | A§7.2, A§7.3 |
| §5.4 | keepalive note; `m1-autosave` waits for `Saved` | A§7.4, A§9.6 |
| §5.5 | `DetectionHost(createWorker, timeoutMs)`, never-rejecting outcome, worker `error` → failed with reason; mask preview bitmap built in the worker; `RawSegment.id` | A§5.2, A§7.10, A§9.2 |
| §5.6 | zero-extent axis guard; `|dot|` snapping; bbox-mismatch warning at placement | A§4.8, A§7.9 |
| §5.7 | `camera3D` scaled by `k` on recalibration | A§4.6, WP-10a |
| §6.1 | detection data types defined once in `@hvm/domain` | A§3.1, A§4 (`detection/types.ts`), A§6 |
| §6.2 | `spatialGrid` dropped; brute force with AABB rejection | A§4.3, A§4.9 |
| §6.3 | single full-resolution bitmap + overview; tiles only if S1 needs them; no pyramid | A§7.1, A§7.6, A§7.7, A§12 (S1) |
| §6.4 | WP-00 ships `shared/files` signatures + stubs; implementation in WP-02 | A§6, WP-00, WP-02 |
| §6.5 | `AppSettings.lastProjectId` removed | A§6 |
| §6 missing | native-module load message; `IMAGE_LIMITS.defaultMaxTextureSize = 4096`; multipart `meta` first; no full geometry on drafts (`clearSpanOf`); S4 also times wall-endpoint drag + 3D rebuild | A§1.4, A§4 conventions, A§6.3, A§7.7, A§8.6, A§12 |
| §7 | unhappy E2E (`m3-detect-failed`, `m1-unhappy-load`, WebGL loss, autosave 404); 2D screenshot test; E2E isolation; R-04 fixture at context level, proven against a worker request; fake-worker host test; preview == commit test | A§9.2, A§9.6, WP-00 |
| §9 | every piece edge extruded (join caps) | A§7.8 |
| sugg. 5–7 | dump script reuses `rasterToWorld`; Biome override allows `@hvm/detection` in `apps/server/scripts/**` only; mutate-leaves convention | A§3.1, A§3.2, A§4 conventions, A§5.4 |
| sugg. 8–12 | proposal geometry computed once; suggested openings never exported; Blob-slice JPEG segment walk; Home drop-zone owner WP-10c; `flipY` texture note | A§6.3, A§7.6, A§7.7, A§7.8, A§7.10, A§7.11 |
| sugg. 13–15 | PUT doc 404; texture default; field order | A§6.3, A§8.6, A§8.7 |
| sugg. 16–21 | system font stack (R-04); WebGL specs `retries: 1`; hand-off template; median-of-20 microbenchmarks (WP-01, WP-07); `samples/plans/README.md`; pdf.js out of Vitest | A§1, A§5.4, A§9.6, A§9.7, A§9.8, A§10.5, WP-03 |

Not taken: nothing material. The `import.meta.glob` contribution-folder alternative is noted but not used (A§7.0):
explicit stub files are easier for agents to find.

---

# Round 2 (v2 → v3 — signed off)

Responds to `02-arch-review-r2.md` (APPROVED WITH CHANGES; no r3). Coordinator ruling: the machine's nvm default
(Node 20) is **not** changed; agents prefix every command instead.

## Required edits

| Item | Change | Sections |
|---|---|---|
| **C1** Node guard | Dependency-free `apps/server/src/nodeGuard.ts` (major ≥ 24, else prints `Node 24 required (found vX). Run "source ~/.nvm/nvm.sh && nvm use" …` and exits 1), imported **first** by `main.ts` and `scripts/dump-fixture.ts`, with the app loaded via dynamic `import()`; the same check throws at the top of root `vitest.config.ts`; existing `try/catch` message kept for other load errors. `ignoredBuiltDependencies: [better-sqlite3]`; "no install script" replaced by "ships `binding.gyp`; pnpm lists it as an ignored build; expected; never approve it". Every agent command runs as `source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && <cmd>`. WP-00 DoD: `nvm exec 20 pnpm test` shows the guard message; WP-02 DoD: server start under Node 20 exits 1 with it. | A§1 (better-sqlite3 row), A§1.4, A§8.1 (tree), A§8.2, A§9.8, WP-00, WP-02, A§12 |
| **C2** E2E without WP-20 UI | New mutating hook `__hvm.mutateDoc(label, recipe)` (= `store.execute`, post-op validated) in WP-10a's `testing/storeHooks.ts`; `m4-split-sync` seeds via `PUT /doc` and changes the wall and `floorShowsPlan` through it; the UI round trips moved to WP-20's `m2-trace-apartment`; `m1-unhappy-load` asserts "walls still render and the wall tool is enabled" | A§7.0 (test hooks row), A§7.13, A§9.6, WP-10a |
| **C3** Op-sequence tests by owner | WP-06 tests its own ops only; WP-08 adds the same invariant (`testing/itemOpArbitraries.ts`); rescale examples, the extreme-k property and one mixed all-ops sequence moved to the *domain/calibration* row (WP-10c, `testing/calibrationOpArbitraries.ts`); shared `assertDocInvariants` from WP-01 (`testing/docInvariants.ts`) | A§9.2, WP-01, WP-06, WP-08, WP-10c |
| **C4** Seam list complete | Seams table extended: Items/Library panels, `plan2d/dropItem.ts`, detection dialogs + `useDetectionSubscriptions`, `ImportPlanFlow`/`RecalibrateDialog`, menu entries (`actions/detection.ts`, `actions/import.ts`), 3D mount points (`ModelItems` stub re-exports WP-11's `ModelBoxesFallback`; picking/floorDrag/WalkRig), GLB entry `openGlbImport()` + `BoundsBadge`, `export/download.ts` → **WP-11**, `workers/rasterPrepare.ts` stub; tree and owns lists updated; WP-00 stubs all of them | A§7.0, WP-00, WP-10b, WP-11, WP-21, WP-30, WP-40, WP-41 |

Optional C1 items not taken: `engine-strict=true` and `engines >=24.15` — jsdom 31 declares `^24.15.0`, so strict
mode would refuse working 24.x below 24.15, and the user decision is `>=24`; the runtime guard covers the real risk.

## Non-blocking notes (all taken)

| # | Change | Sections |
|---|---|---|
| 1 | JSON1 line now says better-sqlite3 13.2.0 / SQLite 3.54.1 on Node 24 | A§8.2 |
| 2 | `apps/web` may import the pure `filterAgainstExisting` on the main thread | A§3.1 |
| 3 | `itemDrag.ts` transfers to WP-40; `itemRotate.ts` stays with WP-30 | WP-30 |
| 4 | Owns-glob exceptions listed for WP-10b's `workspace/**` (RecalibrateDialog, warningCount slot, LayoutSwitcher, frozen `statusSlots.ts`) | WP-10b |
| 5 | Zero-length chain click: the wall tool ignores it (*web/tools*); the `addWalls` drop is tested in *domain/ops* | A§9.2 |
| 6 | Detection smoke uses the per-plan floors (recall ≥ 0.80) | A§9.2 |
| 7 | Other 4xx (415, 421, …) behave like 400 in autosave | A§7.4 |
| 8 | `toAcceptInput` lives in `apps/web/src/detection/toAcceptInput.ts` (WP-21) | A§4.10, A§7.0, WP-21 |
| 9 | Browser back/forward: WP-03's router calls WP-10a's `navigationGuard.confirmLeave()` on every navigation incl. `popstate` | A§7.4, WP-03 |
