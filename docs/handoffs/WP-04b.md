# WP-04b hand-off: detection stages, pipeline, additive filter (session 1 of 2)

Branch `worktree-agent-a36cf9d337b1edc3c`. All commands run on Node 24.18.

**Scope of this session:** order steps (1) spike S2, (2) every stage with unit tests, (3) outcome and suggestions plus gap
bridging, (4) additive filter, (6) fuzz robustness, plus a local sanity fixture. **Not done, by instruction:** (5) tuning
against the WP-04a bench (R-18/R-19 gates) and (7) R-68 outlined/coarse-hatch band pairing. The coordinator resumes this
agent for them after WP-01 and WP-04a merge.

## 1. What was built

All in `packages/detection/src` (pure TS, no runtime import from `@hvm/domain` except the constant `JOIN_TOLERANCE_CM`).

- `image/`: `resampleToWorking` (area average with fractional edge weights, alpha-weighted colour, 1.5 cm/px, never
  upscales, 4000 px cap, exact returned scale), `toGray`, `deltaE76` (+ `rgbToLab`).
- `morph/`: `edt` (exact Felzenszwalb-Huttenlocher; image border is not a source so ROI-cut walls keep thickness),
  `erodeDisk/dilateDisk/openDisk/closeDisk` through the EDT (any radius, O(n)), `components` (8-connected, labels -1 on
  background, `bbox[k]/area[k]` for component k).
- `stages/`:
  - `binarize`: colour path (CIE76, tolerance 15 + 4 x sensitivity, flat-colour cache) or gray path: Otsu (plateau
    midpoint) when between-class share eta >= 0.8, else Sauvola (k 0.2, R 128, window >= 2.5 x max thickness via block
    statistics, 4 px blocks) OR "sure ink" (gray <= min(Otsu, 96)). Extra optional 3rd arg `{ windowPx }`.
  - `consolidateFineHatch` (closing radius max(1, round(1.5 cm/px))), `despeckle`, `buildWallMask` (opening at min
    thickness, white top-hat with 1.5 x max disk, opening again, then `dropCornerSlivers`: small leftover components that
    touch the removed region), `dominantOrientation` (gray gradient histogram in a band around the mask edge, mod 90,
    weighted-mean refinement; robust to a few 45 degree walls), `skeletonize` (Zhang-Suen on a candidate list +
    staircase-corner removal), `pruneSpurs`, `traceSkeleton` (junction clusters become one centroid; `Polyline.free`
    flags which ends are skeleton ends), `typicalThicknessPx` (+ `thicknessFromDt`: 2 x DT - 0.5 px), `extractSegments`
    (RDP 0.4 T, +-3 degree regularization re-fitted through the mean offset, thickness = median, drop > max, free-end
    extension T/2 clipped to the mask), `refineOrientation`, `mergeAndBridge`, `joinCorners`, `scoreAndClassify`,
    `toWorld`.
  - `geom.ts`: private 2-D helpers (not exported from the barrel).
- `pipeline.ts`: `runDetection` composing the stages with per-stage timings and `onProgress(stage, 1)`; never throws.
- `additive.ts`: `filterAgainstExisting` (duplicate drop, node/tee snapping with coincident proposal ends moved together,
  opening re-basing and drop on overlap with existing openings, dangling flags re-derived at JOIN_TOLERANCE_CM).
- `tools/spike-s2.ts`: the spike script (new file; `pnpm --filter @hvm/detection exec tsx tools/spike-s2.ts`).
- Tests: `test/{morph,image,stages,skeleton,segments,additive,pipeline}.test.ts`, shared `test/helpers.ts` (incl.
  `sanityApartment()`).

Coordinate convention (per coordinator): every world-cm value is absolute. `DetectedWall.a/b` are
`roiPx.{x,y} * cmPerPx + p * cmPerWorkPx`; `mask.toWorld.originCm` is the same ROI origin. Covered by a pipeline test with
a non-zero ROI offset (also at 0.75 cm/px, which exercises resampling) and by an additive-through-pipeline test.

## 2. DoD checklist

| Item | Result |
|---|---|
| A§9.2 detection/morph (EDT vs brute force 32x32, open/close known shapes, erode ⊆ mask ⊆ dilate property) | PASS |
| A§9.2 detection/stages (Otsu bimodal, Sauvola light fill, hatch closing, top-hat keeps wall touching shaded square, skeleton of a bar 1 px, RDP, bridging 90 cm gap, join at 10 cm, outcome classes, skeleton thin/connected property) | PASS |
| detection/pipeline: sanity apartment passes, garbage never throws | PASS (the three `clean-filled` synthetic seeds and per-plan floors need WP-04a: **pending**) |
| detection/additive: existing wall suppresses duplicate; endpoint 10 cm from endpoint / centre-line joined exactly; existing walls unchanged | PASS (exact-coordinate asserts) |
| Fuzz: noise, 1x1, all black, all white, zero size, wrong buffer length, NaN/negative/absurd params, fast-check on random small images | PASS |
| `pnpm bench` hard gates (R-18/R-19) | **NOT RUN** (step 5, needs WP-04a) |
| `pnpm typecheck`, `pnpm lint`, `pnpm test` | PASS: 6 packages typecheck; lint 313 files clean; 16 test files, 154 passed, 1 skipped |

Local sanity fixture (`sanityApartment()`, 9 x 6 m at 1.5 cm/px, 20 cm outer walls, 10 cm partitions, 90 cm door gap,
80 cm gap in the bottom wall, text strokes, dimension line, door arc): outcome `good`, 6 walls, all ends joined
(no dangling), confidence 0.96-1, thickness within tolerance, both gaps suggested with width within 20 %, centre within
15 cm. Variants also pass: finely hatched walls (diagonal strokes ~3 cm apart inside an outline), a dark shaded block
touching a wall (top-hat), colour-sample path, 2x finer scan with offset ROI.

## 3. Spike S2 results (Apple M2 Pro, Node 24.18, 4000 x 3000 working mask)

Target: morphology + skeleton <= 2.5 s. **PASS** with ~30 % headroom. No fallback needed.

| Operation | walls + shaded blocks | + clutter |
|---|---|---|
| `edt` (exact, full image) | 171 ms | 142 ms |
| `erodeDisk` r 1.7 | 174 ms | 154 ms |
| `openDisk` r 1.7 | 350 ms | 323 ms |
| `closeDisk` r 1 (hatch consolidation) | 336 ms | 336 ms |
| `buildWallMask` (open + top-hat r 25 + clean-up open) | 1073 ms | 1051 ms |
| `skeletonize` (Zhang-Suen, candidate list) | 177 ms | 144 ms |
| `pruneSpurs` | 74 ms | 70 ms |
| **closing + wallMask + edt + skeleton + prune** | **1831 ms** | **1743 ms** |

Full `runDetection` on the same two floors (rendered as RGBA 4000 x 3000): **2337 ms** and **2453 ms** (R-18 budget 5 s).
Stage split (ms, first floor): binarize 92, consolidate 305, despeckle 65, wallMask 1023, orientation 328, skeleton 373,
trace 52, segments 29, merge 39, join 1, score 30. `wallMask` (six EDT passes) is the obvious place to win time if the
timing bench on slower machines needs it (e.g. skip the final opening when the top-hat removed nothing).

## 4. Deviations and choices

1. **Local 2-D math** (`stages/geom.ts`) instead of `@hvm/domain` geom, whose functions are WP-01 stubs here. The additive
   filter therefore does not depend on WP-01 at run time; only its topology cross-check is skipped (below).
2. `Polyline` gained an optional `free?: { start; end }` (additive; hand-built polylines default to both free).
3. `binarize` gained an optional third argument `{ windowPx }` (Sauvola window needs cm information the A§5.3 signature
   lacks). `dominantOrientation` ignores nothing: it uses `gray` for sub-pixel edge angles.
4. `thicknessFromDt` is `2 x DT - 0.5` rather than `2 x DT` (pixel-centre bias; verified on 5-12 px bars and diagonals).
5. `refineOrientation` (new, exported): theta0 is refined from long skeleton pieces because hard 1-bit edges carry no
   sub-pixel angle. Without it a 4 degree rotated binary plan would be snapped to 0 by the +-3 degree regularization.
6. `mergeAndBridge` also requires similar thickness for silent fusing (spec lists it for merge generally).
7. `scoreAndClassify` returns `dominantAngleDeg: 0` and `binarization: 'otsu'` placeholders; `runDetection` overwrites both.
   `typicalThicknessCm` in the final result is the skeleton mode T (A§5.2), not score's weighted median.
8. `MAX_SEGMENTS = 4000` raw segments: more is treated as noise (`failed`, reason `density`, empty walls).
9. `test/contract.test.ts` (WP-00): removed the "runDetection names its owner" stub test; the synth/bench half is untouched.
10. Failure reasons produced: `no-segments`, `low-coverage`, `density`, `raster-unreadable` (bad buffer/scale), `crash`
    (caught exception). `timeout` belongs to the worker host.

## 5. Wiring / contract change requests

None. (Reminder for WP-21/worker: `DetectionResult.mask.image` is the wall mask at working resolution; `toWorld.originCm`
is the absolute ROI origin, consistent with the wall coordinates.)

## 6. Known issues / TODO for the resume session

- **Step 5 (tuning) is entirely open.** Everything is untested against the WP-04a generator. Constants to tune are named
  in the code: `BIMODAL_ETA`, `SURE_INK_CAP`, colour tolerance, `RDP_EPS_FACTOR`, `REGULARIZE_DEG`, bridge limits,
  `PARALLEL_DEG`, the join radius, `GOOD_COVERAGE`/`FAILED_COVERAGE`, `OVER_THICK_SUGGEST`, `CV_FREE`, the sliver rule in
  `dropCornerSlivers`.
- **Step 7 (R-68) not started**; `style: 'outlined'` currently behaves like `auto`/`filled`.
- `it.skip('TODO(WP-01): buildTopology ...')` in `test/additive.test.ts`: once `buildTopology` exists, assert the joined
  proposal and the existing wall share a node. The filter's own asserts (exact coincidence) already hold.
- Known weak spots to check on the bench: Sauvola on light-fill partitions is marginal (works at ~12 % occupancy in the
  unit test); a wall bordering a same-tone shaded area is eaten (documented limitation, suggestion `pick-wall-colour`);
  walls touching a removed region lose up to ~0.15 x max thickness at the junction; plan-wide skew below ~1 degree is
  only detectable through `refineOrientation`; join clusters use transitive union (a very dense cluster could merge
  more ends than intended).
- `largestCycleAreaPx` requires exact node coincidence (what `joinCorners` produces); crossings without endpoints are not
  planar vertices.
