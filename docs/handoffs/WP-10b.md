# WP-10b hand-off: plan view and workspace chrome

Branch `worktree-agent-a63ef24c65a216de1`. Built on integration commit 3407a69 (WP-01 merged) and merged again with the
integration branch after the coordinator's store edits. Commands ran on Node 24.18; E2E with `HVM_E2E_PORT=5210`.

## 1. What was built

**`plan2d/`**
- `viewport.ts`: `Viewport` (world cm <-> CSS px, `zoomAt` keeping the point under the cursor fixed, `panBy`, `fit`,
  `applyWorldTransform`), zoom clamp 5 %-2000 % (R-28), `classifyWheel`, `wheelZoomFactor`. Camera is raster px, so a
  recalibration never moves it.
- `hit.ts`: `hitTest(world, tolCm, input, cmPerScreenPx?)` with the A§7.6 priority (handles of the selection -> items by
  sortIndex -> openings -> walls -> proposal walls), step filtering (R-27), `itemRotateHandle`, `openingEnds`,
  `HIT_TOLERANCE_PX`/`HANDLE_RADIUS_PX`/`ROTATE_HANDLE_OFFSET_PX`, marquee filters `structureInRect`/`itemsInRect`.
  Uses the document walls directly, so walls without a solid (< 1 cm, `geo.solids[id]` undefined) are fine.
- `renderer.ts`: `PlanRenderer.paint(input, 'raster'|'scene'|'all', surfaces, dpr)`; a throwing layer is reported once and
  skipped. `controller.ts`: `PlanController` (two canvases, rAF painting, fit when `camera2D === null`, pointer/wheel
  input, Space/middle-drag pan, `ToolContext`, `setToolContextProvider`). `PlanView.tsx`: host, empty state ("Drop a
  floor plan"), tool hint, zoom/fit buttons, inline length entry, file/item drops. `planInput.ts`: `selectPlanInput`
  (memoized `PlanRenderInput`). `cursorStore.ts`, `planFileDrop.ts`, `draw.ts` (colours, `drawHandleDot`).
- Layers: `raster` (visible source rectangle of the single bitmap at zoom >= 0.25, overview below, tiles supported,
  hatched "Plan file missing" placeholder, plan opacity/hide), `grid` (5 cm, adaptive), `selection`, `handles`
  (dispatches to `drawStructureHandles`/`drawItemHandles`), `overlays` (dispatch per kind, marquee drawn here).
- `raster/rasterClient.ts` (worker client, `loadRaster`, `RASTER_TILED`), `workers/raster.worker.ts` +
  `rasterLoad.ts` (fetch, ONE full bitmap or 2048 tiles, overview <= 2048, flipped 3D texture <= min(4096, GPU), bitmaps
  **transferred**). The loader is registered when `PlanView.tsx` loads (`registerRasterLoader`).

**Tools/gestures**: `select.ts` dispatcher (select on press, Shift toggle, narrow group on click, marquee on empty space,
hover; forwards every event to `selectStructure`/`selectItems`), `pan.ts`, `gestures/marquee.ts` (generic, caller filter).

**`workspace/` and panels**: `WorkspaceScreen` (+ `useProject`: `loadProject`/`closeProject`, 404 page, unreachable
page + Retry, error page, project name), `Header` (back link, name + rename, undo/redo, ...), `StepTabs` (Furnish gating
with reason, setup checklist), `ViewModeSwitch`, `SaveIndicator`, `Banners` (404 from `save.fatal`, set-scale, no walls,
Furnish hints), `StatusBar` + slots (cursor, scale, zoom, snap/grid), `SplitPane` (global `splitRatio`, keyboard),
`ToastBridge`, `panels/toolbar/Toolbar.tsx` (availability tooltips, R-14), `panels/inspector/Inspector.tsx` (shell),
`editor/actions/run.ts` (`runAction`: availability toast, `DomainError` toast, "not available yet" for stubs),
`testing/planHooks.ts` (`worldToClient`, `setCamera2D`).

**WP-10a wiring requests completed**: workspace calls `loadProject`/`closeProject` and is wrapped in `AppStoreProvider`;
navigation already calls `confirmLeave` (router, WP-03); 404 banner and indicator from `save.fatal`; store toasts shown
through WP-03's `ToastRegion` (`ToastBridge`, honours `ttlMs`, 0 = persistent, no store edit needed); `<ShortcutOverlay/>`
mounted; `registerRasterLoader` + `setToolContextProvider`; refit when `camera2D === null`; grid/snap read from `globalStore`.
**Final-review items**: store toasts render (1); startup wiring owned here (2); one HTTP client: `store/projectApi.ts` is
now a 20-line seam over `api/endpoints.ts` (the fetch code and `HttpError` are gone; autosave keeps its own 4 s signal and
the client's `ApiError.status` feeds the taxonomy) (3); skipped walls tolerated (4).

## 2. DoD

| Item | Result |
|---|---|
| web/plan2d tests (viewport round trip, zoom clamp, `classifyWheel`, hit priority, tools, raster layer, renderer, worker helpers) | PASS: `test/plan2d/*` (61 tests) |
| chrome tests (toolbar gating tooltips, step tabs, banners, save texts, status slots, split pane, inspector shell, toast bridge, workspace load/404/unreachable) | PASS: `test/workspace/chrome.dom.test.tsx` (28), `test/workspace.dom.test.tsx` (9) |
| Spike S1 | PASS, single bitmap (section 5) |
| 8000 px fixture fit-to-view < 3 s headless | PASS: 375-390 ms from navigation to decoded raster + fitted camera (asserted < 3000) |
| Playwright: Home -> new project lands in a working workspace (empty plan state, toolbar, step tabs) | PASS: `e2e/specs/m1-workspace.spec.ts` (4 tests incl. wheel zoom around the cursor, Space-drag pan, F, missing plan placeholder, 404 banner) |
| `pnpm typecheck`, `pnpm lint` (483 files), `pnpm test` (61 files), `pnpm e2e` (port 5210, 11 passed) | PASS |
| Visual check | Screenshots of the empty workspace, the fitted 8000 px plan, split, missing plan and deleted project were reviewed; layout is clear |

## 3. Deviations and decisions

1. **`PlanRenderInput` gained two optional fields** (`rasterPlaceholder`, `gridCm`) in `plan2d/types.ts`: the placeholder
   layer and the grid layer had no other way to know the plan size or the grid setting. Additive; WP-40/42 need not change.
2. `PlanRenderer.paint` takes the canvas contexts: `paint(input, target, {raster, scene}, dpr)`; export passes one context for both.
3. Handles belong to the selection: `hitTest` finds wall endpoints/opening ends only of selected objects, the rotation
   handle only for one selected unlocked item. `drawStructureHandles`/`drawItemHandles` (WP-20/30) must draw at the
   positions `openingEnds`/`itemRotateHandle` return and use `HANDLE_RADIUS_PX`.
4. `select.ts` performs selection itself and then forwards the event to the delegate, so selection works before WP-20/30;
   delegates start their own gestures (check `store.gesture`).
5. `selectPlanInput` guards `selectWarnings`: it is skipped without placements and a thrown error is logged once and
   replaced by no warnings (`computeLayoutWarnings` was still a stub; harmless after WP-07).
6. Edits in files I do not own: `ui/icons.tsx` (icon names, as its header allows), `store/projectApi.ts` (item 3 above),
   `test/session.dom.test.tsx` (HttpError -> ApiError), `e2e/support/plan.ts` (new helper). Router: no edit needed
   (WP-03 already routes through `confirmLeave`, and `WorkspaceScreen` loads the project itself).
7. `keepalive` on the view-state/settings PUTs is gone with the shared client (a final flush on page hide can be lost).

## 4. Wiring requests / contract change requests

- **WP-10c**: call `setPlanFileDropHandler(file => ...)` (`plan2d/planFileDrop.ts`) when the import flow mounts so a file
  dropped on the canvas reaches it; until then a drop shows "not available yet". The empty state's Browse button runs
  `ACTIONS.importPlan`. After an upload: `setPlan(plan)` then `startRasterLoad(store)` (WP-10a note). The raster worker's
  `prepare` requests can reuse `getRasterWorker()` from `plan2d/raster/rasterClient.ts`.
- **WP-42**: the header has no Compare button; it belongs in `LayoutSwitcher`. Second `PlanView`s pass `layoutId` and
  `viewId: 'compareA' | 'compareB'` (test hooks register per view id).
- **WP-20/30**: see deviation 3 and 4. **WP-11**: `View3D` is mounted for Split and 3D, unmounted in 2D.
- No contract change requests beyond deviation 1.

## 5. Spike results

**S1 (8000 x 6000 PNG, single transferred `ImageBitmap` + 2048 overview + 4096 texture), headless Playwright builds,
Apple silicon, 1440 x 860 window, scripted 4 s of circular pan with zoom 12 %-400 % crossing the 25 % switch:**

| | ready after navigation | frame interval p50 / p95 / max | browser RSS (all processes) |
|---|---|---|---|
| Chromium | 392 ms | 16.7 / 16.8 / 16.8 ms (60 fps) | 529 MB before load, 735 MB loaded, 628 MB after (+206 MB) |
| WebKit 27.2 (Playwright build) | 698 ms | 14 / 22 / 27 ms | 757 -> 976 -> 706 MB (+219 MB) |

Both are far below 600 MB for the added memory and hold 60 fps in Chromium; WebKit has p95 22 ms in a headless software
run. **Decision: single bitmap, no tiles** (`RASTER_TILED = false`). Tiled mode is implemented and unit-tested in the
worker and layer; flip the constant if real Safari on hardware shows trouble. Real Safari was not available, only the
Playwright WebKit build. Reproduce: `e2e/specs/spike-s1-raster.spec.ts` (`HVM_SPIKE=1`, needs a config with a webkit project).

**S4(b) on the N-01 fixture with the real WP-01 geometry** (`test/plan2d/s4b.n01.spike.test.ts`): immer preview of a
wall endpoint + `computeWallGeometry` per move: median 0.66 ms, p95 1.29 ms (budget 8 ms: PASS, large margin);
`selectPlanInput` + `hitTest` per pointer move: median 0.02 ms. The 3D wall rebuild share is WP-11's to measure.
WP-10a's own S4 test (its 150-wall doc) now also measures geometry: median 2.27 ms.

## 6. Known issues / TODOs

- Handles, wall/opening/item drawing and drag gestures are WP-20/30 work; today selection outlines and the marquee are
  the only scene content besides the plan image.
- `ItemsPanel`/`LibraryPanel` placeholders render nothing, so the left of the canvas shows only the toolbar.
- Inspector is a shell: with no WP-20 `ProjectSettings` the right column shows only its heading.
- Dismissing a store toast in the UI does not remove it from the store (a persistent save-failure toast stays hidden after
  the user closes it).
- Retina/DPR change without a resize (browser zoom via menu) is picked up on the next resize only.
