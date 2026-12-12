# WP-10c hand-off: plan import and calibration (M1 complete)

Branch `worktree-agent-afea3db0f42c65390`, built on f19646a and merged with integration head 6b9dacd (WP-30, tuned WP-04b).
Node 24.18; E2E with `HVM_E2E_PORT=5212`.

## 1. What was built

**Domain** (`packages/domain`)
- `calibration/calibration.ts`: `cmPerPx`, `rasterToWorld`/`worldToRaster`, `calibrationWarnings` (line < 50 px; longest side
  < 200 or > 10 000 cm), `rescalePercentLabel` ("grows by 7.3 %", "stays the same" below 0.05 %), `calibrationLinePx`.
- `ops/calibration.ts`: `rescaleDocument(doc, k)` (walls, thickness with [2,100] clamp, opening offsets/widths, default
  thickness, placements of EVERY layout; heights/sills/elevations/WxDxH never scale; ends welded like other wall edits;
  walls < 1 cm deleted with their openings -> `droppedWallIds` + `deletedOpeningIds`; `refitOpenings`; `OUT_OF_WORLD`
  checked before any write; `INVALID_ARGUMENT` for k not positive/finite). `setCalibration(doc, cal)` validates the line and
  rescales with k = s_new / s_old when a calibration existed.
- `testing/calibrationOpArbitraries.ts`: `mixedOpSequence` = interleaved structure ops + item/layout ops + rescale/setCalibration
  (including NaN, 0, 1e-9..1e9, zero-length lines).

**Web** (`apps/web/src`)
- `import/planImport.ts` (inspect = size, sniff, extension, header, 150 MP; `preparePlan`; `buildUploadForm` meta-first;
  notices: page 1 of N, downscale, low resolution; `commitPlan`: `setPlan` -> `startRasterLoad`, refit, ROI, Calibrate tool),
  `pdf.ts` (pdf.js loaded on demand, page 1 at min(300 DPI, 6000 px) on white, thumb; pure helpers for tests),
  `prepareClient.ts` (own raster worker per import), `ImportPlanFlow.tsx` (picker input, `setPlanFileDropHandler`, Home hand-over,
  progress card with preview, inline error card with "Choose another file", replace confirmation), `startImportFromHome.ts`
  (inspects BEFORE creating the project, so a bad file leaves no empty project), `workers/rasterPrepare.ts` (EXIF, downscale
  to 8000, PNG re-encode on white, thumb, preview), `editor/actions/import.ts` (`importPlan` opens the picker, `recalibrate`).
- `editor/tools/calibrate.ts` (two clicks or a drag, Shift = 0/45/90, rubber band with live px, step hints, Esc),
  `calibrateFlow.ts` (length -> apply or confirm; preview by running the op on an immer copy), `measure.ts` (basic, unsnapped,
  live readout in the hint pill), `workspace/CalibrateLengthDialog.tsx` + `RecalibrateDialog.tsx` (percentage, effect counts,
  removed/clamped walls, > 10 % advice, OUT_OF_WORLD message, Undo toast).
- **Server** (minimal, requested): `POST /plan` replaces the plan while the stored doc has no calibration (old files and thumb
  removed); 409 once calibrated. `repos/planFiles.ts`: `isUncalibrated`, `deletePlan`.
- **Fixtures** `e2e/fixtures/make-{plans,pdf,bad-files}.ts` and committed outputs (`plan-clean.png` + `.json`, `plan-noise.png`,
  `plan-exif6.jpg`, `plan-2pages.pdf`, `not-image.png`, `truncated.png`, `huge-header.png`; about 380 KB).

## 2. DoD

| Item | Result |
|---|---|
| domain calibration tests (R-11 AC, R-12, R-13 rule, clamp, tiny walls, OUT_OF_WORLD, extreme k, rescale round trip, mixed all-ops, also at `FC_RUNS=1000`) | PASS `packages/domain/test/calibration.test.ts` (25) |
| web/tools calibrate, measure, recalibration, import flow, dialogs, pdf helpers | PASS (`calibrateTools`, `planImport`, `ImportPlanFlow.dom`, `calibrateDialogs.dom`) |
| server replace / 409 | PASS `plan.int.test.ts` |
| Playwright `m1-import-calibrate` (8), `m1-import-pdf` (2), `m1-import-errors` (3), `m1-autosave` (4), `m1-unhappy-load` (2) | PASS |
| 8000x6000 PNG: pick file to decoded, fitted plan | 480-650 ms (limit 2 s) |
| `pnpm typecheck`, `lint`, `test`, `pnpm e2e` (port 5212) | PASS (see final run below) |
| Visual check | Screenshots of plan shown, rubber band, length prompt, measure, replace confirm, recalibrate length/confirm/done, errors, PDF, unreachable, missing plan reviewed; hints shortened after seeing them cut off in split view |

## 3. Deviations and decisions

1. pdf.js 5.7 has no `isEvalSupported` option (removed upstream); not passed.
2. Zero-page PDF has its own message ("This PDF has no pages...") instead of the password text, because the latter would mislead.
3. The length prompt is a dialog (not `ctx.requestText`) so it can show the live scale, warnings and a label; R-12 "Recalibrate / Keep" = "Measure again" / "Keep this scale". It opens on mouse-up, otherwise the mouse-down steals its focus.
4. No toast for an ordinary import (the plan appearing is the answer); toasts only for page count, downscale, low resolution, replace.
5. Loupe (R-11 Should) and rotate-plan (R-10 Could) not built.
6. Edits outside my list (all small): `store/docSlice.ts` (`calibrationScale` now uses the domain `cmPerPx`, WP-10a deviation 1), `editor/availability.ts` (`importPlan` enabled until calibrated), `workspace/Banners.tsx` (secondary "Wrong plan? Replace it" button on the set-scale banner), `workspace/slots/ScaleSlot.tsx` (the scale is a button: calibrate / recalibrate), `apps/server` routes/repos for replace, `test/workspace.dom.test.tsx` (the two stub-era import tests rewritten), new files `calibrateFlow.ts`, `CalibrateLengthDialog.tsx`, `*.module.css`, `prepareClient.ts`, `e2e/support/import.ts`.
7. Final-review items: replace while uncalibrated (done), tiny walls tolerated (rescale deletes them; geometry already tolerates a missing solid), all HTTP through `api/endpoints.ts` (`uploadPlan`).

## 4. Wiring / contract requests

None required. WP-21: `commitPlan` resets `detectionUi.draftParams.roiPx` to the whole new raster. WP-40 takes over `measure.ts`
(`formatDistance` is exported; the overlay has `snapped: false`).

## 5. Known issues

- Replace relies on the server's stored doc: if the user calibrates and undoes within the 1 s autosave window, the server may
  still answer 409 (shown inline).
- The Home drop-zone is only the empty state; E2E reaches it by mocking the list GET.
- Encrypted PDF is covered by the fake-error unit test only (A§9.7).
- A flaky timeout of `detection/pipeline` fuzz appeared once under full parallel load (passes alone); not related.
