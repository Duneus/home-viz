# Architecture review — round 1

- **Reviewed:** `docs/02-architecture.md` v1, checked against `docs/00-brief.md` (authoritative), `docs/01-plan.md` v3
  (authoritative for requirements) and `docs/reviews/*`.
- **Stance:** independent reviewer; I did not write the architecture. The plan's signed-off rulings are not reopened.
- **Date:** 2026-12-12.
- **Method:** I read all four documents in full. I checked the architecture's factual claims with commands: versions,
  engines, prebuilds, the Biome config, zod typing, pnpm argument passing and pdf.js. I ran them in a scratch
  folder, outside the repo (§2).

---

## 1. Verdict: **CHANGES REQUIRED** (targeted; no decision is reversed)

The architecture is strong, and I endorse its central decisions:

- a dependency-free `domain` package with **one** wall-geometry function that every consumer uses;
- one JSON document per project, with **immer-patch undo** and a **`{op, preview}` gesture** that both views render;
- **Canvas2D** for 2D; a **merged wall mesh** and **instancing** in 3D;
- detection as pure TS in a **worker that decodes the raster itself**, cancelled with `terminate()`;
- exact version pins. I verified them (§2), and the better-sqlite3 prebuild analysis is correct.

The interfaces are mostly precise enough to hand to Sonnet agents. It is **not yet safe to fan out**, for three
reasons:

1. **The work plan cannot run as drawn.**
   - It has a dependency inversion, an oversized package on the critical path, and pure logic buried in late UI
     packages (A5).
   - Parallel packages write the same files, and several mount points have no owner (A6).
2. **Some cross-package contracts are ambiguous or missing.**
   - Degenerate geometry can produce NaN, which permanently blocks autosave (A2).
   - The detection join radius, the opening-offset meaning and stale proposals are unspecified (A3).
   - The benchmark metrics that gate M3 are under-defined (A4).
3. **A few Musts have no architectural home** (A1).

All fixes are edits to `02-architecture.md`. Apply A1–A6, then a **delta review (r2) of A1–A6 only**.

**Keep as is.**
- The §2 conventions, which I re-derived:
  - `R(θ)` is clockwise on screen in y-down coordinates.
  - `rotation.y = −θ` maps local front (0, 1) at 90° to (−1, 0), in both 2D and 3D.
  - The top camera looks down −Y with screen-up = −Z, so screen-right = +X.
- The A§4.4 algorithm. It mirrors plan §2.1b step for step.
- The immer merge rule: concatenate `patches`, prepend the new `inversePatches`.
- The R-13 rescale as one op over all layouts.
- The GLB transform order `S·T·Q` with X→W, Y→H, Z→D, and world-axis pre-multiplication `q' = r·q`.
- The three layers of import enforcement.
- The server error model.
- The REST surface (apart from the A1 gaps).

---

## 2. Verification log

| Claim | Check | Result |
|---|---|---|
| Every pin in A§1 exists | `npm view` on all 40 packages | **All exist.** |
| Pins run on Node 20.19 | `engines` fields | vite and plugin-react need `^20.19 ‖ ≥22.12`; vitest 4.1 needs `^20 ‖ ^22 ‖ ≥24`; jsdom 27 needs `^20.19 ‖ ^22.12 ‖ ≥24`; Playwright 1.66 needs `≥20`. pdfjs-dist 5.7.284 declares `≥22.13 ‖ ≥24`: this is fine in the browser, but see the pdf.js row below. |
| better-sqlite3: "12.9.0 is the last release with a Node 20 darwin-arm64 prebuild" | GitHub release assets | **Correct.** 12.9.0 ships `node-v115` (Node 20), `v127` (22), `v131` (23), `v137` (24) and `v141` (25) for darwin-arm64. 12.10.0–12.11.1 have no `v115`, and 13.x needs Node ≥ 22. So the pin also runs on Node 22, 24 and 25. |
| Peer ranges | `npm view … peerDependencies` | r3f 9.8.2 needs react `>=19 <19.4`, and 19.3.1 fits. drei 10.7.9 needs r3f `^9` ✓. vitest 4.1.12 needs vite `^8` ✓. plugin-react 6.3.1 needs vite `^8` ✓. |
| The Biome excerpt (A§3.2) works | Ran Biome 2.6.10 on the excerpt verbatim, with violating files | All 4 planted violations were reported. The `preset` key is accepted. |
| zod ↔ interface `Equals` asserts compile | tsc 5.9.3 + zod 4.6.7 over `.extend`, `.superRefine`, tuples, records, literals and nullables | **Compiles.** |
| pdf.js option names (A§7.7) | `pdfjs-dist@5.7.284` types and folders | `wasmUrl`, `iccUrl`, `cMapUrl` and `standardFontDataUrl` all exist, as do the `cmaps/`, `standard_fonts/`, `wasm/` and `iccs/` folders. |
| pdf.js under Node 20 | `node -e` on 20.19.6 | `Promise.withResolvers` is **undefined** in Node 20, and `build/pdf.mjs` uses it 26×. Node tests must not import pdfjs-dist (suggestion 21). |
| `pnpm test -- --project domain` (A§9.8) | pnpm 10.26.1 | pnpm strips the leading `--`, so Vitest receives `--project domain` ✓. |
| "Node 20.19 available" | `nvm` | 20.19.6 is the default. **Node 22.17.0, 24.14.1 and 24.18.0 are also installed.** This matters for the Node ruling (§10). |
| How far behind latest the pins are | `npm view <pkg> version` | vitest 5.1 (Node ≥ 22.12), jsdom 31.2 (Node ≥ 22.22 / 24.15), better-sqlite3 13.2 (Node ≥ 22), @fastify/static 11, TypeScript 7.0. Nothing in v1 needs any of them. |

---

## 3. Requirements coverage

Every Must has an architectural home **except the gaps below**. Coverage by area:

| Area | Musts | Home | Status |
|---|---|---|---|
| Projects & persistence | R-01–R-05 | server routes/repos (WP-02), Home (WP-03), store/history/autosave/view-state (WP-10), no-external fixture (WP-00) | Covered. R-02 robustness → A2 |
| Plan import | R-06–R-08 | sniffing (`shared`), raster worker, `pdf.ts`, `ImportPlanFlow` (WP-10) | Covered |
| Calibration | R-11–R-14 | `domain/calibration`, tools, `availability.ts` (WP-10) | Covered. R-13 depends on WP-20 → A5 |
| Detection | R-15–R-21, R-67 | WP-04, WP-21 | Covered, but needs A3/A4. **R-68 unowned** → A1 |
| Structure editing | R-22–R-27, R-29 | WP-01, WP-20 | Covered. **R-21 confirm/dismiss UI unowned** → A1 |
| Pan/zoom | R-28 | `Viewport`, `classifyWheel` | Covered |
| Items & library | R-30–R-37 | WP-05, WP-30, WP-41 | **R-34 gaps** → A1. R-33 3D drop ownership → A6 |
| Arranging | R-42, R-45–R-47, R-50–R-52 | WP-40 (+ WP-30 rotate) | Covered |
| 3D | R-53–R-56 | WP-11, WP-50 | **R-53 floor-texture toggle has no field** → A1 |
| Layouts & compare | R-59, R-60 | WP-42 | Covered |
| Export | R-63–R-66 | WP-40, WP-11 | Covered. Export-menu ownership → A6 |
| NFRs | N-01–N-03, N-05–N-07, N-09 | `perf-drag`, bench, SQLite pragmas + atomic writes, `onlyBuiltDependencies`, Playwright projects, test plan | Covered |
| §7 Must rows | | | **World limit ±100 000 cm not placed** → A1/A2 |
| §5.3 shortcuts | | | **`?` overlay unowned** → A1 |

**Gaps by R-ID:**
- **R-34**: model placements can't be saved to the library, and catalog/box library thumbnails have no storage or rule.
- **R-53**: no floor-texture toggle.
- **R-68**: conditional Must with no owner.
- **R-21**: confirm/dismiss UI has no owner.
- **§7**: world extent not placed.
- **§5.3**: `?` overlay has no owner.
- **API (WP-02 is told to build the complete API in Phase 1)**: model assets have no load path.

---

## 4. Blocking issues

### A1. Some Musts have no home, and the Phase-1 API has holes
**Problem.**
- **R-34, "Save to library works from any placement."**
  - `POST /api/library` takes catalog/box only ("model items come from `/api/models`"), so a resized model placement
    can't be saved.
  - "The Library tab offers … thumbnails", but `library_items` has no thumbnail column and `POST /api/library` is
    JSON-only. Nothing says how catalog or box thumbnails come about.
- **R-53, "toggle to a solid colour."** No field holds the toggle. `ProjectSettings` has only `floorColor`, and
  `ViewState.planHidden` is the R-26 2D hide toggle.
- **R-68 has no owner.**
  - It is Should, but it is **automatically Must** when any sample is tagged `outlined` or `hatched-coarse`.
  - WP-04 stops at "tune to gates", and the bench only *prints* "R-68 promoted to Must".
  - The coordinator action to obtain real plans is still open, so this can trigger late with nobody assigned.
- **R-21, confirm by choosing the type in the inspector / dismiss with Delete.** Neither WP-20 (which owns
  `OpeningInspector` and the `suggestedOpenings` layer) nor WP-21 lists it.
- **§7, "world limited to ±100 000 cm" (Must, M1).** This is not in `limits.ts`, the zod schemas or any op.
- **§5.3, `?` shortcut overlay.** No owner.
- **Model asset loading.**
  - `AppState.modelAssets` holds "global assets referenced by this project", but `ProjectBundle` carries no assets and
    there is no list endpoint. The client would have to issue one `GET /api/models/:id` per asset.
  - Placing from the library also needs the asset's orientation and `fileUrl`.
  - WP-02 builds "the complete API" in Phase 1, so this hole would mean reopening the server later.

**Required change.**
- `POST /api/library` also accepts `kind: 'model'` with an existing `modelAssetId`; the server checks that the asset
  exists.
- State the thumbnail rule in A§8.7 and on `LibraryItemDto.thumbnailUrl`:
  - catalog/box items: `thumbnailUrl = null`; the UI draws the 2D glyph from `buildParts`;
  - model items: `thumbs/model-<assetId>.png`.
- Add `ProjectSettings.floorShowsPlan: boolean` (default `true`, in history like the other settings).
  - WP-20's `ProjectSettings` inspector shows it.
  - WP-11's `<Floor/>` reads it.
- Add `ProjectBundle.modelAssets: ModelAssetDto[]` (assets referenced by the document's placements) and
  `GET /api/models?ids=…`.
- **R-68:**
  - Assign it as **WP-04b step 7**, "band pairing for outlined and coarsely hatched walls", started only after R-18
    passes.
  - Make it mandatory before M3 integration if any `samples/plans/*.json` carries those tags; the bench then
    hard-gates those plans as R-67 says.
- **R-21 confirm/dismiss UI** → WP-20. It already owns the opening inspector and the `suggestedOpenings` layer; test
  it with a fixture document that contains suggested openings.
- **`?` overlay** → the keyboard owner (WP-10a, after A5).
- **World extent:** `WORLD_EXTENT_CM = 100_000` in `limits.ts`, enforced as in A2.

### A2. Non-finite or degenerate data can permanently block autosave, and autosave has no error taxonomy
**Problem.**
- **No minimum wall length or finiteness rule.** Zero-length walls are easy to produce:
  - double-clicking at the chain start;
  - dragging an endpoint onto its other end;
  - typing a length of `0`;
  - an extreme recalibration.

  `dir = norm(b − a)` then becomes NaN, and the NaN propagates into solids, snapping and the document.
- **The failure path ends in data loss.**
  1. `JSON.stringify` writes NaN as `null`.
  2. `ProjectDocSchema` rejects the whole document with 400 `VALIDATION_FAILED`.
  3. A§7.4 retries the same invalid document forever.
  4. From then on, **every** edit is unsaveable, and all of it is lost on reload.

  Any op bug that leaves a dangling reference (an opening pointing at a deleted wall, for example) fails the same
  way, because the schema refines referential integrity.
- **A§7.4 treats every failure alike.**
  - A deterministic 4xx is retried forever.
  - A 404 (the project was deleted in another tab) isn't handled.
  - Leaving a project through in-app navigation disposes the store without guarding unsaved edits. `beforeunload`
    only covers tab close and reload.

**Required change.**
1. **Add `MIN_WALL_LENGTH_CM = 1` to `limits.ts`** as a numerical floor (tools may enforce a larger UX minimum).
   Ops never write a shorter wall:
   - `addWalls` and `acceptDetection` skip the wall and report it in a new `StructureReport.droppedWallIds`;
   - `rescaleDocument` deletes it (with its openings) and reports it. R-13's toast already lists deleted objects;
   - the edit ops (`moveEndpoints`, `moveWalls`, `setWallLength`, `splitWall`) throw
     `DomainError('DEGENERATE_WALL')`.

   Callers handle it this way:
   - tools and the inspector validate before calling;
   - `updateGesture` catches `DomainError` and **keeps the last valid preview**;
   - `computeWallGeometry` skips walls below the floor and never returns non-finite numbers.
2. **zod:** every number is `.finite()`, and every world coordinate lies within `±WORLD_EXTENT_CM`. A recalibration
   that would push geometry outside the extent is refused with a message.
3. **Tests and guards:**
   - A property test in the structure-ops package (A5): random op sequences over fixture documents, including
     degenerate inputs, always yield `ProjectDocSchema.parse` ✓ and finite geometry.
   - In dev and test builds (including the E2E build), `execute` runs `ProjectDocSchema.safeParse` on the result and
     throws on failure. An op bug then surfaces in the step that caused it, not as a failed save minutes later.
4. **Autosave error taxonomy (A§7.4):**
   - **Retry:** network errors, timeouts and 5xx (including the Vite proxy's 502/504 when the API server is down).
   - **400, 413, 422:** don't auto-retry. Show the persistent error with "Copy diagnostics", keep the edits in memory,
     and retry on the next change.
   - **404:** show "This project no longer exists" with a link to Home, and stop saving.
   - **In-app navigation away while `hasUnsaved()`:** call `flushNow()`. If that fails, confirm before leaving.

### A3. Detection contract: three ambiguities that cross package boundaries
**Problem and required change.**

1. **The R-20 join radius is undefined.**
   - **Problem.**
     - `filterAgainstExisting` says "snap new endpoints within `JOIN_TOLERANCE…`" (truncated in the source), and
       `addWalls` joins at 0.5 cm.
     - Detected endpoints essentially never land within 0.5 cm of an existing wall. An additive re-run would leave a
       gap at every junction with existing walls.
     - A unit test written with a 0.4 cm fixture would still pass.
   - **Required.**
     - `filterAgainstExisting` extends or trims each surviving endpoint that lies within **`max(T, 15 cm)`** of an
       existing endpoint or centre-line onto it, as plan §4.3 step 8 does among detected walls.
     - It writes exact coordinates: the existing endpoint for a node, the projection for a tee.
     - `addWalls` then sees exact coincidence. Existing walls are never moved.
     - Add a test with a 10 cm gap.
2. **`offsetCm` means different things in different types.**
   - **Problem.**
     - `Opening.offsetCm` is the distance from `a` to the opening's **centre**.
     - `SuggestedOpening.offsetCm` is only "offset from the wall's a".
     - `GroundTruthFile.openings.offsetCm` is undefined.
     - The internal gaps are `s0/s1` intervals.
     - A mismatch shifts every accepted or scored opening by `width/2`.
   - **Required.** Every `offsetCm` in the codebase means **centre-line distance from `a` to the opening centre**.
     State this in A§5.2, A§5.4, the dump script and the metrics (A4).
3. **Proposals can go stale.**
   - **Problem.**
     - The run and the review are asynchronous, and the UI stays interactive. The user can recalibrate, draw or delete
       walls while a proposal is pending.
     - The proposal holds world cm at the *old* scale, plus an `existing` snapshot taken when the run started.
   - **Required.**
     - A calibration change cancels a running detection and clears any proposal. Alternatively, Recalibrate is disabled
       while a proposal exists; pick one and state it.
     - At Accept, re-run `filterAgainstExisting` against the **current** document on the main thread (pure, a few ms)
       before `acceptDetection`.

### A4. Benchmark metrics are under-defined, and an aggregate-only gate can hide a broken plan
**Problem.** The bench is WP-04's definition of done and the M3 gate. Several parts of it are loose:

- Whose `T` does recall use in "`max(5 cm, T/2)`"?
- Does false-positive length (FP) apply the 10° angle condition?
- How are GT corners enumerated? Do collinear continuations or X nodes count? Which detected walls "match" near a
  corner?
- What does "aggregate" mean? If it is a length-weighted micro-average over ≥ 20 plans, one plan at 50 % recall still
  passes, and the per-plan "not failed" check only catches coverage < 40 %.
- The 5 s gate applies "at 4000 px", but `GATED_SET` contains no fixture that reaches the 4000 px working cap.
- The noisy gate, "outcome ∈ {good, partial, failed}", is always true.

An agent tuning to the gate will resolve each of these leniently.

**Required change.** Make the following **normative** in A§9.4, and unit-test each on hand-made cases (a missing
wall, an extra wall, a 6 cm offset, an 11° skew, a joined and an unjoined corner).

**Matching.**
- Sample GT and detected centre-lines every 2 cm, including both ends.
- A GT sample `s` on GT wall `g` **matches** detected wall `d` iff:
  - `dist(s, segment d) ≤ max(5 cm, t_g/2)`, and
  - the undirected angle between `g` and `d` is ≤ 10°.
- `s`'s matched wall is the nearest such `d`.

**Per-plan metrics.**
- **Recall** = matched GT length ÷ GT length.
- **FP** = length of detected samples that match no GT wall under the same rule, using that GT wall's `t_g` ÷ detected
  length.
- **Thickness-OK** = share of matched GT length where `|t_d − t_g| ≤ max(3 cm, 0.3·t_g)`. Using 90 % of matched length
  as the R-18 gate is accepted as an interpretation.
- **Corners.**
  - Each angularly adjacent pair of member walls meeting at ≥ 30° at a GT node or tee is one corner. Collinear
    continuations don't count; an X node yields 4.
  - A corner is **joined** iff the detected walls matched to the GT samples nearest the corner on both walls are
    distinct, and are connected by a node or tee in `buildTopology(detected)` within `max(15 cm, t_max)` of the GT
    corner.
- **Opening recall** (reported only) = IoU ≥ 0.5 of the `centre ± width/2` intervals on the matched wall.

**Gate (synthetic clean).**
- Micro-averaged aggregates: length-weighted, corners count-weighted.
  - Recall ≥ 0.90.
  - FP ≤ 0.10.
  - Thickness-OK ≥ 0.90.
  - Corners ≥ 0.85.
- **And** per-plan floors, which catch a plan hidden by the aggregate:
  - outcome ≠ failed;
  - recall ≥ 0.80;
  - FP ≤ 0.20.
- Print both levels.

**Timing.**
- `GATED_SET` includes ≥ 2 fixtures (one filled, one finely hatched) whose working image hits the 4000 px cap, e.g. a
  60 × 40 m multi-unit floor at 1.5 cm/px.
- Gate on the median of 3 runs ≤ 5 s × `HVM_BENCH_TIME_FACTOR`.
- Noisy timing fixtures at the cap: ≤ 10 s.

**Noisy behaviour gate.** No throw, ≤ 10 s, and `failed` ⇒ `suggestions` is non-empty and includes `draw-manually`.
Recall is printed, not gated.

The thresholds stay "initial; tune them, but keep gating", per R-67.

### A5. Work breakdown: a dependency inversion, an oversized critical-path package, and pure logic scheduled too late
**Problem.**
1. **The inversion.** WP-10 (Phase 2) must ship R-13's `rescaleDocument`, including "thickness clamp + refitOpenings",
   with tests (the A§9.2 calibration row). But `refitOpenings` is in `ops/openings.ts`, owned by WP-20 in Phase 3.
2. **WP-10 is three or four agents' work, and it sits on the critical path.** It contains:
   - the whole store: doc, history, gesture, session and view slices, autosave, selectors, `loadProject`, view-state
     persistence;
   - the keyboard capture stack and the actions registry;
   - availability;
   - the entire plan2d framework: viewport, renderer, layers, hit-testing;
   - the raster worker (prepare and tiles), PDF import and the import flow;
   - workspace chrome;
   - domain calibration, the rescale and its dialog;
   - three tools, four E2E specs and three fixture generators;
   - **two spikes** (S1, S4).

   WP-04 is similarly two packages: a generator with six variants and noise, metrics, a bench CLI, 13 stages and an
   open-ended tuning loop.
3. **Pure, fully specified domain logic sits inside late UI packages.**
   - WP-20 (Phase 3): `walls/edit.ts`, `ops/walls|openings`, `snapDraw`.
   - WP-30 (Phase 4): `ops/items`.
   - WP-40 (Phase 5): `arrange/*`, `export/*`.
   - WP-42: `ops/layouts`, `layouts/*`.
   - WP-50: `walk/*`.
   - WP-21: `ops/detection`.

   All of it depends only on WP-01/WP-05, yet each late agent must write the hardest logic and its UI at once, against
   stubs.

**Required change.**
- Move **`refitOpenings`** (and the clamp helper `placeOpening` uses) into **WP-01** as `walls/openingFit.ts`. It is part
  of the §2.1 contract (clear span), and both WP-10 and WP-20 need it.
- Split **WP-10**:
  - **WP-10a store core**: `store/**`, history, gesture, autosave, selectors, view-state, keyboard, actions,
    availability, spike S4. It depends only on WP-00 and can start in Phase 1.
  - **WP-10b plan view**: `plan2d/**`, viewport, the hit framework, raster worker `load` and tiles, pan/zoom, and
    workspace chrome (header, status bar, banners, split pane, step tabs, mount points from A6). Spike S1. Starts after
    WP-03.
  - **WP-10c import + calibration**: raster worker `prepare`, `pdf.ts`, `ImportPlanFlow`, domain calibration and
    rescale, the recalibration dialog, calibrate/measure tools, the m1 specs and their fixtures. Starts after 10a and
    10b.
- Add Phase-2 **domain packages**, in parallel with WP-10a/b and WP-11:
  - **WP-06 structure ops**: `walls/edit`, `ops/walls`, `ops/openings`, `arrange/snapDraw`, `ops/detection`, plus the A2
    property test.
  - **WP-07 arrangement, export and walk domain**: `arrange/*` (with the 4 ms test), `export/*`, `walk/*`.
  - **WP-08 items and layouts domain**: `ops/items`, `ops/layouts`, `layouts/diff`.

  The UI packages (20, 21, 30, 40, 42, 50) then wire real functions.
- Split **WP-04**:
  - **WP-04a**: generator, ground truth, metrics and the bench CLI, using a trivial detector.
  - **WP-04b**: stages, pipeline, additive filter, tuning, and R-68 (A1). It integrates against 04a's sets.
- With `select.ts` and the inspector pre-split (A6), **WP-20 and WP-30 may run in parallel** after WP-10c.
- Redraw the A§11.1 graph. A shape that works:

```
Phase 0  WP-00 scaffold + contracts + seams (A6)
Phase 1  WP-01 geometry (+openingFit) | WP-02 server (+A1 API) | WP-03 web shell+Home | WP-04a synth+bench
         | WP-04b detection stages | WP-05 catalog+GLB math | WP-10a store core
Phase 2  WP-06 structure ops | WP-07 arrange/export/walk domain | WP-08 items/layouts domain
         | WP-10b plan view | WP-11 3D view (integrates after 10a/10b)
Phase 3  WP-10c import + calibration
Phase 4  WP-20 structure editor UI  ∥  WP-30 items & library UI
Phase 5  WP-21 detection UI | WP-40 arrange + exports UI | WP-41 GLB | WP-42 layouts & compare UI
Phase 6  WP-50 3D interaction + walk          Phase 7  WP-60 hardening
Critical path: 00 → 03 → 10b → 10c → 30 → 40 → 50 → 60 (each node now one agent-sized)
```

### A6. File ownership: parallel packages write the same files, and several mount points have no owner
**Problem.** A§11.2 defines "owns" as exclusive write access, but several files break that rule:

| File / seam | Conflict |
|---|---|
| `editor/tools/select.ts` | Owned by WP-10 ("base"), WP-20 ("structure parts") **and** WP-30 ("items parts"). |
| `workspace/SplitPane.tsx`, `ViewModeSwitch` | WP-11 "provides split view wiring", but `workspace/**` is WP-10's, and **both run in Phase 2**. |
| `workspace/Header.tsx` | WP-40 (`ExportMenu`) and WP-42 (`LayoutSwitcher`) both mount into it, **in parallel** in Phase 5. |
| `export/ExportMenu.tsx` | WP-11 needs the 3D entry in M4; the file belongs to WP-40 (M6). |
| 3D drop handler (R-33) | Listed under WP-30, but `view3d/**` is WP-11's and `view3d/interaction/**` is WP-50's. |
| `testing/hooks.ts` (WP-03) | Extended by WP-10 (`worldToClient`), WP-11 (`floorToClient`) and WP-50 (`frameStats`). |
| `StatusBar` warning count; compare route in `router.tsx`; compare mode in `WorkspaceScreen` | WP-40 and WP-42 write into WP-03/WP-10 files. |
| `StepTabs.tsx` (WP-20) | WP-30's Furnish UI needs it. |
| Registries | "Append-only" lines still conflict when parallel branches append at the same place. Delete, duplicate, nudge and rotate are shared entries that WP-20 *and* WP-30 must implement, not appends. |
| Unowned | `snapToleranceCm`, `fixtureDoc.twoLayouts()`, plus the A1 items. |

**Required change.** WP-00 (and WP-10b for the chrome) creates every seam up front, so no file is edited by two
packages.

**Registries.**
- WP-00 **pre-registers every known entry**, with stub implementations in per-package files:
  - all `ToolId`s;
  - the full §5.3 action and shortcut table;
  - the fixed layer order in `plan2d/layers/index.ts`, one file per layer;
  - inspector sections by selection kind;
  - export-menu items;
  - test hooks.
- Later packages fill only their own files. (Equivalent: per-package contribution folders collected with
  `import.meta.glob`, which Vite 8 and Vitest 4 both support.)
- Cross-kind actions dispatch on `selection.kind`: `actions/structure.ts` (WP-20), `actions/items.ts` (WP-30).

**Select tool.** Split `select.ts` into a dispatcher (WP-10b) plus `selectStructure.ts` (WP-20) and `selectItems.ts`
(WP-30), chosen by hit kind.

**Placeholders.** WP-00 creates these, each owned by the package that fills it; WP-10b mounts them:

| Placeholder | Owner |
|---|---|
| `view3d/View3D.tsx` | WP-11 |
| `view3d/interaction/dropItem.ts` | WP-30, carved out of WP-50's `interaction/**`; WP-11 mounts it |
| `workspace/LayoutSwitcher.tsx` | WP-42 |
| `compare/CompareView.tsx` | WP-42 |
| `export/ExportMenu.tsx` (item registry) | WP-11 adds 3D; WP-40 adds 2D and CSV |
| `panels/warnings/WarningsPanel.tsx` | WP-40 |
| status-bar slots | WP-40 fills the warning count |

The router gets the `?compare=` route on day one.

**Test hooks.** `testing/hooks.ts` exposes `registerTestHook(name, fn)`; each package registers from its own file.

**Ownership changes.**
- `StepTabs` moves to WP-10b.
- `gestures/itemDrag.ts` and `tools/measure.ts` **transfer** to WP-40 in Phase 5. This is a sequential handover, not
  co-ownership.
- Assign `snapToleranceCm` to WP-07 (`arrange/tolerance.ts`), and `fixtureDoc.twoLayouts()` to WP-08.

**Contract-change rule** (add to A§11.3). After WP-00, a change to A§4–A§6 lands as its own small commit on `main`,
approved by the coordinator, and every active branch rebases onto it. Otherwise interface drift only appears at merge
time.

---

## 5. Contract soundness

### 5.1 TS interfaces — **sound**
The interfaces are well typed, ids and timestamps are arguments, and the `Equals` assertions compile with zod 4.6.7
(verified). Beyond A1–A3:
- `AcceptInput.medianThicknessCm` vs `stats.typicalThicknessCm`: the latter is the *mode* (§4.2). Define the default
  thickness as the length-weighted median of the accepted walls' thicknesses, computed in `toAcceptInput`.
- `placeOpening` when the clear span has no room: throw `DomainError('NO_ROOM')`.
- `moveWalls` when the moved wall's own end is T-attached: re-project it onto the host along the moved wall's
  direction (the §2.1d rule, mirrored). If that fails, detach.
- Enumerate the `DomainError` codes in WP-00.
- Ops' reports must hold ids and primitives only. Immer revokes draft proxies after `produce`.

### 5.2 Geometry contract — **sound**; it needs degenerate-case rules (A2) and two more invariants
- **Add invariants:**
  - every `Blocker.polygon` is convex with positive area (SAT depends on it);
  - every output is finite.
- **Widen the property-test generators:**
  - walls shorter than their neighbours' thickness, which trim to nothing (the "positive-area piece" case);
  - tees approaching at shallow angles;
  - collinear nodes with unequal thickness.
- **Define `WallNode.point`** when member endpoints differ within tolerance: use the first member's coordinates.
- **Document a v1 limitation:** exposed cap "steps" are not `FaceSegment`s. These occur at collinear nodes of unequal
  thickness and at acute square-offs. Snapping and walking ignore those few centimetres.
- **Caching:** use a `WeakMap` keyed on `(walls, openings)` identity instead of a single entry. Otherwise the proposal
  overlay (different walls) and the document thrash one cache slot every frame.

### 5.3 Immer-patch undo with `{op, preview}` gestures — **sound; recommended**
Recomputing the preview from the committed document each move keeps preview and commit on one code path. Clarify:
- **Merging.** Never merge into a step after an undo or redo, or while `future` is non-empty. The merge window rolls
  from the last merged nudge.
- **Doc-mutating actions during a gesture** (Delete, Mod+D, arrows) are ignored. R and Shift+R during an item drag fold
  into the gesture.
- **Wall chain (R-22).** Each click commits its segment as one step, so the 3D view and autosave follow the chain. Esc
  drops only the rubber band.
- **Warnings during a drag.** Also drop committed warnings whose `otherId` is a dragged item, and mirror
  `meta.warnings`. Otherwise a stationary item stays red after the dragged item leaves it.

### 5.4 Whole-document autosave — **sound once A2 is applied**
- `flushNow()` on `visibilitychange` can't rely on `fetch` with `keepalive`, which is limited to 64 KB, while documents
  run 120 KB–1 MB. The `beforeunload` prompt is the real guard; say so.
- The `m1-autosave` "reload within 2 s" step must wait for `Saved` (or ≥ 1.4 s) before reloading. Otherwise it tests
  the leave prompt, not persistence.
- Last write wins with `overwroteNewer` is the right scope, since two tabs are only a Could.

### 5.5 Detection worker protocol — **sound**, given A3
- `DetectionHost` takes `timeoutMs` and a worker factory, so a unit test with a fake worker can cover cancel, timeout
  and crash → respawn → next run.
- Map the worker's `error` message (raster fetch or decode failure) to `failed` with a reason, never to a rejected
  promise.
- Build the mask preview in the worker (a coloured `ImageBitmap`, transferred). Converting a 16 MP mask to RGBA on the
  main thread costs 30–80 ms, close to R-15's 50 ms limit.
- Internal to WP-04b: give `RawSegment` a stable `id`. `gaps[].segIndex` and `joinedEnds[][]` are invalidated when
  `joinCorners` prunes or trims segments, and trimming end `a` shifts `s0/s1`.

### 5.6 GLB normalization — **sound**, and it matches R-35
- **Zero-extent axes.** Guard flat models (a rug plane, so `sy = 0`): if an oriented extent is < 1e-4 m, use scale 1 on
  that axis. Otherwise the matrices become `Infinity`/NaN.
- **Snapping.** `snapToOrientation` compares by `|dot|`, because `q` and `−q` are the same rotation.
- **Placement time.** Recompute the oriented box with the same code and compare it with the stored `orientedBBoxM`.
  Warn on a mismatch (for example after a three.js bump) instead of silently re-scaling.

### 5.7 Recalibration across layouts — **sound**
One op, one step, every layout. Coincident endpoints stay *exactly* equal under scaling, and projected tees stay on
their hosts within float error. Beyond A2 (degenerate walls, world extent) and A3.3 (proposals):
- scale `camera3D.position/target` by `k`, or reset it to the isometric preset;
- the `layoutToActivate` rule correctly doesn't switch, because the active layout is affected.

---

## 6. Over- and under-engineering

**Simplify:**
1. **Detection types are declared twice.** `DetectionParams`, `DetectionOutcome` and `StageName` appear in `shared` and
   in `detection`, with an equality check in `apps/web`. Define them **once**, in `@hvm/domain` (they are pure data),
   and import them from there.
2. **Drop `spatialGrid` from the collision path.**
   - At the N-01 scale (200 items, ~600 blocker prisms), a brute-force loop with AABB rejection checks one dragged item
     in well under 1 ms.
   - Keep the opaque `CollisionWorld`; add a grid only if the 4 ms test fails.
3. **Raster tiles: let S1 decide.**
   - Chrome draws the visible source rectangle of one 8000 px `ImageBitmap` cheaply.
   - Start with one full-resolution bitmap plus the overview, and add tiles only if S1 (Safari) needs them.
   - Build no multi-level pyramid.
4. **Keep the serial phase short.** WP-00 should ship `shared/files` **signatures and stubs**; the sniffing
   implementation and its tests (~150 lines plus fixtures) belong in Phase 1 (WP-02).
5. **`AppSettings.lastProjectId` is unused** by any requirement. Drop it.

Everything else is appropriately lean: three enforcement layers, the Host guard, startup `quick_check` with backups, and
JSON1 queries are all cheap and earn their place.

**Missing** (beyond A1–A6):
- an ABI-mismatch message at server start (§10, Node ruling);
- probing `MAX_TEXTURE_SIZE` before the 3D pane exists. The raster worker needs it at project open. Use 4096, or a
  throwaway WebGL2 context;
- multipart field order: `meta` first, then files, so the server can validate as it streams;
- a rule that ops avoid full `computeWallGeometry` on immer **drafts**. Proxy reads cost several times plain reads, so
  `refitOpenings` should compute clear spans locally for the touched walls only. Spike S4 should also time a
  wall-endpoint drag on N-01: geometry recompute, ops on drafts and the 3D wall rebuild.

---

## 7. Testing strategy

**Assessment.** It is concrete enough for agents to execute:
- named per-module example and property cases;
- server tests through `inject` with temporary data directories;
- named Playwright scenarios per milestone;
- committed fixture generators;
- one `verify` command.

Unhappy paths are covered for imports, the server going down, GLB failures, Cancel and Discard. **Add:**
1. **Data validity.**
   - The A2 random-op property test over `ProjectDocSchema`.
   - A test that a gesture's preview equals its committed result, for every gesture kind.
2. **Geometry.** The convexity and finiteness invariants and the widened generators (§5.2).
3. **Unhappy E2E paths, each cheap:**
   - detection **Failed** UI: a noise image → mask, suggestions, "Draw walls manually";
   - **plan file missing** at load: delete it from the temporary data directory → hatched placeholder;
   - **WebGL context loss** via `WEBGL_lose_context.loseContext()` → overlay → Retry;
   - **server unreachable on load** → full-page message;
   - autosave **404** (project deleted in another tab).
4. **A 2D screenshot test** of `fixtureDoc.apartment()` (joins, door arcs, window lines), matching the 3D one.
5. **E2E isolation.** With `workers: 2`, the global library and the project list are shared, so specs must not assert
   emptiness or counts of global entities.
6. **The R-04 fixture** must be proven to catch a request issued from a **worker**: plant one once in WP-00. If
   `page.on('request')` misses it, use `context.route`.
7. **Detection.** The A4 metric unit tests, plus the fake-worker host test (§5.5).

**Are the benchmark metrics well-defined?** Not yet; see A4.

---

## 8. Work breakdown

- **Is WP-00 sufficient?** Yes for *contracts*: types, stubs, schemas and protocols as code is the right move. No as a
  *seam* foundation. It must also create:
  - the registries with every known entry;
  - the placeholder components;
  - `registerTestHook`;
  - store selector stubs, which WP-11 consumes in parallel with WP-10;
  - the `DomainError` codes;
  - a `@hvm/domain/testing` skeleton.

  It should also hand the sniffing implementation to Phase 1 (§6, item 4).
- **Are the parallel packages independent?** Not as drawn (A6). The real parallel collisions are WP-10 ∥ WP-11 on the
  split view, and WP-40 ∥ WP-42 on the header. Interface drift is controlled only by "never change silently"; add the
  contract-change rule (A6).
- **Is the dependency order correct?** One inversion: rescale needs `refitOpenings` (A5). Otherwise it is consistent
  with the plan's critical path.
- **Is each package sized for one agent?**
  - **No:** WP-10 (split three ways) and WP-04 (split two ways).
  - **Borderline:** WP-20 and WP-40. They become right-sized once their domain halves move to WP-06 and WP-07.
  - **Right-sized:** WP-01, 02, 03, 05, 11, 21, 30, 41, 42, 50.

---

## 9. Tech choices

- **Canvas2D vs Konva.** Canvas2D (§10). Konva's retained graph would be a second model of the store. Its built-in
  hit-testing doesn't know wall `s`-parameters, opening ends or rotation handles. And `react-konva` puts drags through
  reconciliation.
- **Biome.** Endorsed; the excerpt is verified (§2). One fast tool with one config suits agents. Accept the loss of
  type-aware lint rules: `tsc` strict covers most of it.
- **Node 20 pins vs Node 22/24.** See the ruling in §10.
- **Merged wall mesh.** Endorsed: one draw call, one shadow caster, rebuilt only on structure change. Clarify that
  *every* edge of each piece is extruded, join caps included. Otherwise walls of different heights show holes at
  joins.
- **Instancing.** Endorsed: about 1 200 part instances become 2 draw calls; `setColorAt` carries tints. This directly
  serves N-01's p95 ≤ 20 ms with shadows on.
- **Risky or unknown versions.** None are unknown; all exist (§2). Watch these:
  - **React** is capped at `<19.4` by r3f 9.8, so pin it and never bump it alone.
  - **pdfjs-dist** must stay out of Node tests (suggestion 21).
  - **better-sqlite3** binaries are tied to the install-time Node ABI (§10).
  - **Vite 8 (Rolldown)** is the youngest major in the set. Module workers, `?url` and `import.meta.glob` are
    supported; keep plugins to `@vitejs/plugin-react` only.
  - **TypeScript 5.9** over 7.x: agreed.

---

## 10. Rulings on the debatable points

| Point | Ruling | Reason / conditions |
|---|---|---|
| **Whole-document saves** | **Uphold** | Atomic, simplest, and negligible on localhost at 120 KB–1 MB. Immer patches remain the escape hatch above 5 MB. *Conditions:* A2 (finite and valid documents, error taxonomy). |
| **Canvas2D hand-written renderer** | **Uphold** | Immediate mode over pure geometry: hit-testing runs in Node, compare panes and export are one class, and there is no second scene graph. *Conditions:* keep the framework in WP-10b small; add the 2D screenshot test (§7). |
| **Synchronous detection, terminate-to-cancel** | **Uphold** | Cooperative cancel would need yields in every stage for no user benefit; respawning costs one decode. A busy worker can still post progress. *Conditions:* §5.5 (injectable timeout, `error` mapping, worker-side mask bitmap). |
| **Full preview document per pointer move** | **Uphold, gated by S4** | Immer copies one record per move, and preview and commit share one path. The `overrides` fallback keeps the renderer API. *Conditions:* S4 also times a wall-endpoint drag on N-01; ops avoid full geometry on drafts (§6). |
| **Node 20 pins** | **Uphold for v1, without locking to Node 20** | The pins are verified on 20.19, and per engines and prebuilds they also run on 22.12+/24. Nothing in v1 needs a newer major. *Conditions:* (1) set `engines.node` to `^20.19.0 \|\| ^22.12.0 \|\| ^24.0.0`, not `>=20.19.0` (better-sqlite3 12.9.0 has no prebuild for Node 26); (2) WP-00 runs `pnpm install && pnpm test` once under Node 24.18 (`nvm exec`) in a scratch clone; (3) the server catches better-sqlite3's `NODE_MODULE_VERSION` error and prints "run `nvm use` or `pnpm rebuild better-sqlite3`". This machine has four Node versions under nvm, and the binary matches the Node version that ran the install. (4) A coordinator action (§12). |
| **Benchmark metric definitions / aggregate gates** | **Change** (A4) | Normative definitions; micro-averaged aggregates **plus** per-plan floors; dedicated 4000 px timing fixtures; a non-vacuous noisy gate. |

Other rulings on choices I was asked to assess: merged wall mesh **uphold**; instancing **uphold**; Biome **uphold**;
Konva **reject**; raster tiling **defer to S1** (§6, item 3).

---

## 11. Non-blocking suggestions

**Contracts**
1. `wallGeometryCached`: use a `WeakMap` keyed by identity (§5.2).
2. Add the §5.1 clarifications to A§4: `NO_ROOM`, tee handling in `moveWalls`, the median definition, the `DomainError`
   list.
3. Add the §5.3 gesture rules to A§7.2 and A§7.3: merging, actions during a gesture, per-segment wall chains,
   symmetric drag warnings.
4. Clear the selection's dangling hover/overlay references on undo, as well as the selection itself.
5. `GT` ROI and calibration in the dump script: reuse `rasterToWorld`/`worldToRaster` from `domain` so the ROI
   rounding (wall bbox + 50 cm) is in one place.
6. The dump script imports `@hvm/detection/bench`. Allow `apps/server/scripts/**` to do so as a devDependency, and add
   a Biome override that still bans `@hvm/detection*` in `apps/server/src/**`.
7. Ops convention: mutate leaf records in place (`delete doc.placements[id]`, `doc.walls[id].a = …`). Never reassign a
   top-level collection (`doc.placements = {…}`). A reassignment yields one coarse patch: history entries balloon and
   `affectedLayoutIds` can no longer name the layout.

**Web**

8. Proposal geometry: compute it once, when the result arrives, and store it on `proposal`. Don't recompute it per
   frame.
9. Suggested openings are excluded from the 2D PNG export (R-21: "aren't exported"). Make it an explicit export-layer
   rule.
10. The JPEG header scan (A§6.3): walk segments by slicing the `Blob` at offsets, not a fixed 1 MiB head. Large APP or
    ICC segments can push SOF past 1 MiB.
11. The Home drop zone's "callback stub" (WP-03) needs a named wiring owner: WP-10c.
12. ImageBitmap textures ignore `flipY`. Create the 3D texture bitmap with `imageOrientation: 'flipY'` or flip the UVs.
    Note it in A§7.8.

**Server**

13. `PUT /doc` on a missing project returns 404 `NOT_FOUND`. The client handles it per A2.
14. Add the `MAX_TEXTURE_SIZE` default (4096) to `IMAGE_LIMITS` (§6).
15. State the multipart field order, `meta` first, in A§8.6 (§6).

**Process and tests**

16. R-04 lists "fonts": state that the UI uses the system font stack (no web fonts), so that item is satisfied by
    construction and nobody adds a Google Fonts link.
17. Keep `retries: 0` globally, but let WebGL-dependent specs (`m4-*`, `m8-*`) opt in with
    `test.describe.configure({ retries: 1 })`. Headless WebGL timing is the likeliest source of flakes.
18. Hand-off notes: use one template (contract changes, deviations, spike results, numbers). Coordinators merge faster
    with a fixed shape.
19. Microbenchmark assertions (the 2 ms geometry and 4 ms collision budgets) should report medians over ≥ 20 runs
    against the generous bound, as A§11.2 already does for WP-01. Apply the same to WP-07.
20. Keep `samples/plans/` README instructions (how to trace and dump) in the repo, so the user can add real plans
    without asking.
21. **pdf.js in Node tests:** `pdfjs-dist` 5.7 uses `Promise.withResolvers`, which Node 20 lacks (§2). Test the
    `PasswordException` → message mapping with fake error objects (match on `name`), and never import pdfjs-dist in
    Vitest. If a test must import it, use `pdfjs-dist/legacy/build/pdf.mjs`.

---

## 12. Coordinator actions (outside the architecture)

1. **Node version, one question to the user.** "Node 20 reached end-of-life on 2026-04-30, and Node 24 LTS is already
   installed on this machine via nvm. Should the project standardise on Node 24?"
   - **If yes:** set `.nvmrc` to 24 and `engines` to `^24`. The current pins work unchanged. Optional bumps (Vitest 5,
     jsdom 31, better-sqlite3 13, @fastify/static 11) are allowed but not needed.
   - **If no:** keep the ruling in §10.
2. **Real plans (still open from plan review r2 §5).** These decide whether R-67 is hard and whether R-68 becomes Must
   (A1). Ask for them before WP-04b tuning starts, not at M3 integration.
