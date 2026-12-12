# WP-10a hand-off: store core

Branch `worktree-agent-aca4f3c3f9f5fbfb7` (from integration commit 8c115ab). All commands run on Node 24.18
(`PATH` pointed at the nvm 24 bin directory; E2E with `HVM_E2E_PORT=5207`).

## 1. What was built

All under `apps/web/src`.

**Store (`store/`)**
- `store.ts`: types as A§7.1 plus `ExecuteOptions { mergeKey?, validate? }`; `createAppStore` (vanilla zustand +
  `subscribeWithSelector`, doc deep-frozen, stale `activeLayoutId` normalised to the first layout), `AppStoreProvider`,
  `useAppStore`, `useAppStoreApi`.
- `docSlice.ts`: `execute` (immer `produceWithPatches`; recipe returns nothing so a report is never taken as the new
  state; zero patches = no step; dev/test/`VITE_HVM_CHECKS=1` or `validate: true` run `ProjectDocSchema.safeParse` and
  throw `"<label>" produced an invalid document: <path>: <msg>` with state unchanged), `undo`/`redo`, gestures
  (`beginGesture`/`updateGesture`/`commitGesture`/`cancelGesture`). Every doc change goes through one `docChange`:
  version +1, history, gesture dropped, selection/hover/overlay pruned, active layout kept valid (R-05b via
  `layoutToActivate`), **camera3D scaled** by k = s_after / s_before whenever the calibration scale changes (so a
  recalibration step scales by k, its undo by 1/k, its redo by k again; first calibration and null camera untouched).
- `history.ts`: `pushStep` (merge rules of A§7.2, 200-step limit, rolling 1 s window), `undoStep`/`redoStep` (moved steps
  lose their `mergeKey`, which is how "never merge after undo/redo" is enforced), `affectedLayouts` (from patch paths),
  `layoutToActivate` (multi-layout rule, plus fallback when the active layout vanished).
- `sessionSlice.ts`, `viewSlice.ts`: session and view actions (no-op updates skipped; `setStep` clears the selection and
  drops a tool the new step does not offer; `setActiveLayout` clears an item selection; toasts self-dismiss after
  `ttlMs`, `ttlMs: 0` = persistent).
- `autosave.ts`: `AutosaveController`, full taxonomy of A§7.4 (see tests): 300 ms debounce, 1 s max wait, single flight,
  4 s request timeout, backoff 1/2/4/8 s then 10 s forever on network/timeout/5xx, any 4xx except 404 stops until the
  next change (which retries once), 404 sets `fatal: 'not-found'` and stops. `flushNow()` resolves when saved and
  **rejects** if it cannot save (the navigation guard relies on that).
- `session.ts`: `startSession(store, {api, rev})` wires autosave to `docVersion`, the persistent "Changes can't be saved"
  toast (+ "Copy diagnostics": last 10 step labels and the error, `diagnostics.ts`), view-state pusher (1 s debounce, one
  retry, `persist.ts`), keyboard, tool `deactivate` on tool change, `beforeunload`, `visibilitychange` (flush), leave
  guard, test hooks.
- `loadProject.ts`: `loadProject(projectId, {api?})` (bundle -> `migrateDoc` -> store with `modelAssets`, view state,
  plan; starts session and raster load; one project open at a time; a superseded load returns an inert store) and
  `closeProject(store)`.
- `navigationGuard.ts`: `confirmLeave(ask = window.confirm)` flushes, else asks "Leave without saving?".
- `selectors.ts`: all of A§7.1, memoized on input identity (`selectRenderDoc`, `selectGeometry`,
  `selectActivePlacements`, `selectWarnings` with the symmetric drag rule, `selectCmPerPx`, `selectCalibration`).
- `projectApi.ts`: small local fetch adapter (`ProjectApi`, `HttpError` with `status`, `httpProjectApi`).
- `globalStore.ts`: app settings only (snapping, grid, splitRatio), loaded once and persisted via `PUT /api/settings`
  (suggested by WP-00's hand-off). `rasterLoader.ts`: `registerRasterLoader`, `startRasterLoad(store)`.
  `errors.ts`: `reportActionError` (DomainError -> toast).

**Editor**
- `editor/keyboard/keymap.ts`: `matchShortcut` (notation of `shortcuts.ts`), `installKeyboard(store)` (one `keydown`
  listener; order: text-field guard (Esc blurs) -> open overlay -> capture stack -> tool `onKeyDown` -> shortcut table,
  gated by availability with an explanatory toast), held-modifier tracking (Space/Alt/Shift, reset on blur).
  `capture.ts` (stack), `overlayStore.ts`, `toolContext.ts`, `ShortcutOverlay.tsx` (generated from `SHORTCUTS`,
  platform key names, Esc/scrim/button close).
- `editor/actions/common.ts`: undo, redo, fit (`setCamera2D(null)`), view modes, Esc cascade, grid toggle, overlay toggle,
  tool switching (availability-checked).
- `editor/availability.ts`: `toolAvailability`, `actionAvailability`, plus `stepAvailability`; results are interned so
  they are safe as React selectors; `availabilityInput` is memoized.
- `testing/storeHooks.ts`: `getState`, `getDoc`, `mutateDoc(label, recipe)` = `execute(..., {validate: true})`.

## 2. DoD checklist

| Item | Result |
|---|---|
| A§9.2 *web/store*: history push/merge/limit; no merge after undo; `layoutToActivate` incl. multi-layout | PASS (`history.test.ts`) |
| gesture preview/commit/cancel = one/zero steps; **preview == commit for each of the 7 gesture kinds** (test-local ops) | PASS (`store.test.ts`) |
| `updateGesture` keeps last valid preview on `DomainError`; commit uses last valid op | PASS |
| selection/hover/overlay pruning after undo; dev validation rejects an op writing NaN | PASS |
| random op sequences: undo all -> original; redo all -> final (fast-check, 100 runs) | PASS |
| A§9.2 *web/autosave*: debounce/max-wait; single flight; `retrying` within 5 s on timeout and 5xx (500/502/504); backoff 1/2/4/8/10 s; 400/413/422/415/421 -> `error`, no auto retry, retry on next change; 404 -> `not-found`, stops; `hasUnsaved`; navigation guard | PASS (`autosave.test.ts` 20 tests, `session.dom.test.tsx`) |
| view-state persistence incl. camera3D scaling on recalibration, undo and redo | PASS |
| `loadProject` with `modelAssets`; raster load; leave guard; `beforeunload`; visibilitychange flush | PASS |
| keyboard: matching of every table entry on both platforms, capture stack, Esc cascade, gesture gating, overlay | PASS (`keyboard.dom.test.tsx`) |
| availability (R-14, R-27) | PASS (`availability.test.ts`) |
| `testing/storeHooks.ts` incl. `mutateDoc` (validated) | PASS (`session.dom.test.tsx`) |
| S4 spike with numbers | PASS (section 6) |
| `pnpm typecheck`, `pnpm lint` (326 files), `pnpm test` (17 files, 200 tests), `pnpm e2e` (scaffold, port 5207) | PASS |

## 3. Deviations and decisions

1. **`calibrationScale` is local** (`docSlice.ts`, same formula as the domain's `cmPerPx`) because `cmPerPx` is a WP-10c
   stub and the store (camera scaling, `selectCmPerPx`) must work earlier. Swap to the domain function once WP-10c lands.
2. **Undo/redo during a gesture**: the store cancels the gesture and then undoes (A§7.2). The keyboard dispatcher
   ignores Mod+Z/Shift+Z, Delete, Mod+D, arrows, L, X during a gesture (A§7.3); R/Shift+R are ignored unless the
   gesture is `item-drag` (the controller folds them in). Any `execute` also drops a running gesture (its preview
   would be stale).
3. **R-14 gating** also applies when there is no plan (reason "Import a plan first"); the R-09 blank project (Could) is
   therefore not supported by the gates. Select and Pan stay enabled before calibration.
4. `fitToView` sets `camera2D` to `null` ("fit"): the plan view must refit whenever `camera2D` becomes null.
5. `execute` throws `DomainError`; callers (tools/actions) catch it with `reportActionError(store, e)`. The dispatcher does.
6. Ops must be deterministic: commit re-runs the gesture's final op on the committed doc (that is what makes preview ==
   commit). An op that generates ids or timestamps inside must receive them from the caller.
7. Edited a WP-00 test (`test/registries.test.ts`): the "actions throw a message naming the owner" case used
   `ACTIONS.undo`, which is now real; it uses `ACTIONS.newLayout` (WP-42) and the `confirmLeave` title was reworded.
8. `store/globalStore.ts` (settings only), `store/projectApi.ts`, `store/rasterLoader.ts` are extra files in my folder.

## 4. Wiring requests

- **WP-03 (router/workspace route)**: call `loadProject(projectId)` on mount and `closeProject(store)` on unmount; wrap the
  workspace in `<AppStoreProvider store>`; call `confirmLeave()` for links, programmatic navigation and `popstate`
  (already specified). Render a 404 from the rejected `loadProject` (error has `status`). The shell's `api/` client can
  replace `httpProjectApi` (pass `{ api }`); its error must carry a numeric `status`. Render `save.fatal === 'not-found'`
  as the "This project no longer exists" banner and `save.status` as the indicator; render `toasts` (honour `ttlMs`; the
  store already removes expired ones).
- **WP-10b**: mount `<ShortcutOverlay />` inside `WorkspaceScreen`; call `registerRasterLoader(...)` (S1 loader) at
  module init and `setToolContextProvider(store => ToolContext)` from `PlanView` so keyboard-triggered tool calls
  (`onKeyDown`, `cancel`, `deactivate`) get real `hitTest`/`requestText`; refit when `camera2D === null`; read the
  grid/snap setting from `globalStore`.
- **WP-10c**: after a plan upload call `store.getState().setPlan(plan)` then `startRasterLoad(store)`; the `modelAssets`
  extension helper (`GET /api/models?ids=`) is left to WP-30/41 (`addModelAssets` exists).
- **WP-30/WP-20**: wrap the ops in `execute`/gestures; pushing nudges use `mergeKey: 'nudge:' + sortedIds.join(',')`.
- No contract change requests.

## 5. Known issues / TODOs

- Store-only budget measured for S4(b); the `computeWallGeometry` and 3D wall rebuild share needs re-measuring when
  WP-01 and WP-11 land (the test already measures it automatically once the stub is replaced).
- Toast ttl timers are plain `setTimeout`s and are not cleared when a project closes (harmless, they dismiss on a dead store).
- `confirmLeave` uses `window.confirm`; WP-03 may pass a styled dialog through its `ask` parameter (synchronous boolean only).
- Keyboard repeat is allowed for every shortcut (holding Mod+Z keeps undoing, holding arrows keeps nudging).

## 6. Spike S4 results (Apple silicon laptop, Node 24.18, Vitest, jsdom-free node env, two runs)

Document: 150 walls, 60 confirmed openings, 1000 placements in 5 layouts (`test/s4.spike.test.ts`).

| Measurement | median | p95 | target |
|---|---|---|---|
| (a) `produce` moving 1 item | 0.27 ms | 0.35 ms | < 1 ms: PASS |
| (a) `produce` moving 20 items | 0.29 ms | 0.36 ms | < 1 ms: PASS |
| (a) full `updateGesture` (produce + setState + a subscriber on `gesture.preview`) | 0.17 ms | 0.21 ms | < 1 ms: PASS |
| (b) store preview of a wall-endpoint move (150 walls) | 0.03 ms | 0.04 ms | part of 8 ms |
| (b) `computeWallGeometry` + 3D wall rebuild | not measurable: WP-01 stub, WP-11 not built | | < 8 ms: open |
| commit (`execute`: patches, history push), production build | 0.14 ms | 0.20 ms | - |
| commit with post-op zod validation (dev/test/E2E builds) | 1.9 ms | 2.2 ms | ~10 ms estimated in A§7.2: better |

Conclusion: fallback (a) ("overrides" instead of a full preview doc) is **not needed**; the full-preview-doc design
holds with > 3x margin. For (b) the store consumes about 0.03 ms of the 8 ms; the fallback decision ("incremental
geometry") depends on `computeWallGeometry`, to be re-measured with the same test once WP-01 is merged. The test's
assertions use the median; p95 jitters when other agents' processes run.
