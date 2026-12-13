# Hand-off: acceptance fixes

Fixes for `docs/reviews/04-acceptance-review.md` (verdict "READY WITH MINOR FIXES"). Branch
`worktree-agent-a4b787c694d953531`, based on integration commit `b194fea`.

## 1. What was built

### Blocking: keyboard shortcuts behind open dialogs
- `apps/web/src/ui/dialogRegistry.ts` (new): a stack of the open modal dialogs (`registerModal`, `isModalOpen`,
  `closeTopModal`).
- `ui/Dialog.tsx`: every open `Dialog` registers itself; its `requestClose` respects `dismissible`.
- `editor/keyboard/keymap.ts`: after the text-field check and the shortcut overlay, while a modal is open the handler
  returns without running tools, captures or shortcuts. Esc calls `closeTopModal()` and `preventDefault()`s (so the
  native `cancel` does not close it a second time), wherever focus is (button, swatch, body). It no longer reaches the
  "deselect" shortcut.
- `import/glb/GlbImportDialog.tsx`: when the picker shows an error, focus moves to the error paragraph
  (`tabIndex=-1`); the disabled file input had dropped focus to `<body>`.
- Tests: `apps/web/test/keyboard.dom.test.tsx` ("with a modal dialog open": Delete/Backspace/Undo/R/3/`?` ignored,
  selection kept; Esc closes the topmost dialog from a button or the body, once; stacked dialogs; a non-dismissible one
  stays). E2E: a new step in `m5-furnish` focuses the custom-box dialog's Close button, presses Delete, Undo and R, then
  Esc; the dialog closes, the placements are unchanged and the selection is kept.

### E2E reliability (M1)
- `data-ready="true"` on the 3D view container, set one animation frame after the first rendered frame
  (`view3d/SceneRoot.tsx`, reset to `false` when a canvas mounts).
- `e2e/support/view3d.ts`: `ready3d(page)` and `appReady(page)` (waits for `__hvm.getDoc`, then `data-ready`), both with
  a 45 s timeout; `settled()` now waits for `data-ready` first. `appReady` replaces the 5 s `__hvm` poll in m5-furnish,
  m6-arrange-export, m7-glb, m8-3d-drag, m8-walk and perf-drag.
- `test.setTimeout(90_000)` on the two long GLB tests and on the long m5 test.

### Recalibration toast Undo (M2)
`editor/tools/calibrateFlow.ts`: the toast's Undo captures `docVersion` after the recalibration. If the document
changed since, it does not undo; it shows "You have edited the plan since the scale changed, so this Undo is off.
Press Ctrl/Cmd+Z ...". Test in `test/plan2d/calibrateTools.test.ts`.

### 3D framing and export (M3)
- `selectFramingBounds` (`view3d/sceneSelectors.ts`) now frames the walls' bounds; with no walls, the items; with
  neither, the plan sheet. An item dragged far outside the walls no longer widens the view. Tests in
  `test/view3d/framing.test.ts`.
- 3D PNG export (`view3d/export3d.ts`): a landscape pane is exported as is. A portrait or square pane (aspect < 1.2)
  becomes a 3:2 landscape picture on the pane's long side (810 x 1636 became 1636 x 1091 at 2x). The camera keeps the
  current view direction and is re-fitted to the framing bounds at the new aspect, on a clone of the live camera
  (the live camera and its layers are no longer touched). I looked at the exported PNG: the apartment is centred and
  the furniture is visible.
- Note: before this change the live camera already framed the walls (not the sheet) once walls existed; the sheet was
  only framed for a freshly calibrated project with no content. What made the furniture look small was the narrow
  split pane and the 3D export of that tall pane. Both are addressed (export), and the framing order is now as asked.

### Toasts (M4)
`ui/toastStore.ts`: at most 2 visible; a new toast replaces the oldest (a toast that stays until dismissed, such as
"Changes can't be saved", is evicted last); a toast with the same key or the same kind and text is merged; plain info
toasts without an action last at most 5 s. `ui/Toast.module.css`: the region moved to the bottom left (above the status
bar), 320 px wide, compact, and the toast text ignores pointer events (only Undo and dismiss are clickable), so it
never blocks a click on the work beneath. The inspector (including "Save to library") and the 3D view are clear.
Tests: `test/ui/toastStore.test.ts`.

### Measure tool (M5)
- Snap radius is `min(8 screen px, 5 cm)` (`measureSnapToleranceCm`), so 100 cm clicked reads about 100 cm at low zoom.
- The selected item's size and clearance labels are hidden while the Measure tool is active (`PlanRenderInput.measuring`,
  `plan2d/layers/dragLabels.ts`). Tests in `test/arrange/measureSnap.test.ts`, `test/arrange/dragLayers.test.ts`,
  `test/plan2d/calibrateTools.test.ts`.

### Small items
- Snap angle (M6): the detected drawing angle is stored in whole degrees modulo 90 (`wholeDegrees` in
  `detection/toAcceptInput.ts`: 89.9 becomes 0), and the Project settings field shows whole degrees.
- Detection label "good" at 58 % recall (M8): **left as is, it follows plan 4.5**. "Good" is defined by *coverage*
  (the share of wall-mask pixels explained by an output wall rectangle) >= 70 %, a closed cycle of >= 10 m2 and a
  density of 0.2-3 m/m2. Coverage is not recall against ground truth: a noisy plan can have its mask well explained
  while walls that are faint in the mask are missing. The thresholds in `packages/detection/src/stages/score.ts` match
  the plan. Tightening the label would be a product decision (it needs a different signal, such as the share of
  low-confidence walls).
- Dev server log (M10): **skipped**. `pino-pretty` is not installed, cannot be fetched offline, and is a new
  dependency outside A§1. `HVM_LOG_LEVEL=warn` already quiets the log.

## 2. Not done (explicitly)
- M7 (detect card covers the region-drag area), M9 (test hooks in production, a documented decision), M11 (small items):
  out of scope for this package.

## 3. Deviations / wiring requests
None. No contract changes. One optional field (`PlanRenderInput.measuring`) was added to the plan render input.

## 4. Gate results
- `pnpm typecheck`, `pnpm lint` (0 warnings), `pnpm test` (106 files, 1411 tests): green.
- `pnpm e2e` 3 times in a row: 68 passed, 1 skipped (S1 spike), 0 failed, 0 flaky each time (about 1.2 min each; the
  review's run took 3.7 min and failed).
- `pnpm e2e:smoke` (WebKit + Firefox): 2 passed.
- `pnpm bench`: all hard gates PASS.
