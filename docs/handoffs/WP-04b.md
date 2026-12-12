# WP-04b hand-off: detection stages, pipeline, additive filter, tuning, R-68 (sessions 1 and 2)

Session 2 (tuning, seams, corner doors, anti-aliasing, R-68) is described in section 7; sections 1-6 are the session-1 note
(the DoD table there is superseded by section 7).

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

## 7. Session 2: tuning, seams, R-68

**Final gate status: `pnpm bench --detector real` passes every hard gate** (R-18 aggregate and per-plan, timing at the
4000 px cap, R-19 behaviour). `pnpm typecheck`, `pnpm lint`, `pnpm test` (67 files, 951 tests) are green. The branch
contains the integration head merged in at the end of the session.

### 7.1 What changed

Order followed the coordinator's: seams first, then anti-aliasing, then the corner-door work, then tuning, R-68 last.

- **Seams (now owned here).** `synth/solids.ts` rasterizes `computeWallGeometry` solids (openings passed as confirmed, so
  the domain cuts them: each wall contributes its `pieces`); `drawWalls` lost its `gaps` parameter and `openingGaps` is
  gone. `bench/topology.ts` is an adapter over `buildTopology` (junction order and host semantics preserved, so layouts
  and metrics did not change; one extra rule kept on top of the domain: a wall whose interior hosts a node counts as a
  member, so an X of two stems on one wall still has 4 corners). The `TODO(WP-01)` test is un-skipped and asserts real
  `buildTopology` node/tee results on the additive filter's output.
- **Anti-aliasing.** The generator draws at 2x and box-averages down (`SynthOptions.supersample`, default 2; the two
  4000 px timing plans and the capped noisy plan stay at 1x because their cost is the point). Hatch strokes are
  `strokePx = ss` wide so their physical width is unchanged.
- **Doors next to corners (generator).** About 30 % of doors and passages sit snug against a junction: jamb 0, 0, 5, 10 or
  15 cm from the perpendicular wall's face (`placeOpenings`). They are part of `GATED_SET` (it is the same generator).
- **Doors next to corners (detection).** `joinCorners` has an end-gap bridge: a free end of a wall that is attached at its
  other end, at least 100 cm long, whose own direction runs into another wall 50-250 cm away across (almost) empty wall
  mask (support <= 0.3) is extended to that wall (tee, or a node when the host also ends there) and a `GapPx` (end to the
  host's face) becomes a suggested opening. Tests: `segments.test.ts` (0 cm and 10 cm stubs, gap filled / too short / too
  long / loose stroke) and `cornerDoor.test.ts` (raster level, 0 cm and 10 cm).
- **Tuning (all principled, no thresholds loosened, ground truth untouched):**
  1. The wall-mask opening needs a stroke strictly wider than the minimum thickness (r = min/2 + 0.5 px). A 3 px stroke
     (anti-aliased / resampled 2-3 cm pens) no longer passes for a 5 cm wall. This removed nearly all furniture, title
     block and scale-bar false positives (clean FP 12.4 % -> about 5 %).
  2. Hatch consolidation is physical: radius 1.5 cm / (cm per px) with no 1 px floor. On coarse scans (2.3 cm/px) the old
     1 px floor fused double furniture outlines into fake 8 cm walls (+ an epsilon so radius 1 does not round to 0.9999999).
  3. Spur pruning caps the limit at 1.5 x the spur's own thickness (median 2 x DT along it); the global 1.5 T (T = exterior
     thickness) deleted every stub partition shorter than 36 cm that ends in a thick wall.
  4. `extractSegments` drops the skeleton "knee": a piece shorter than T between a junction and the next RDP bend.
  5. Oblique pieces are re-fitted by total least squares on the points away from the ends (junction knees bent the end
     points; 3 degrees of error put chamfer corners 14 cm off).
  6. `skeletonize` keeps at least one pixel per component (Zhang-Suen erased small irregular blobs; found by the property
     test).
  7. Pipeline refactor: `analyse(ctx, style)` runs everything after binarization for one wall style; stage timings of a
     second attempt add up.
- **R-68 (Should, report only).** `stages/bands.ts` `pairBands`: gaps <= max thickness between ink pixels along rows and
  columns are filled, only filled runs >= 100 cm along the wall survive, the two directions are united and a closing of
  2/3 of the maximum thickness joins corners. `style: 'outlined'` uses it; `style: 'auto'` tries filled first and falls back
  to it only when the filled outcome is not `good`, and takes it only if its outcome is strictly better. Filled plans are
  therefore untouched. Bands are paired along the image axes (plans upright within a few degrees); tests in `bands.test.ts`.

### 7.2 Final bench tables (`pnpm bench --detector real`, Apple M2 Pro)

```
== Synthetic clean (R-18, HARD) ==
fixture                      outcome  recall  FP      thick   corners  open    time      floors
clean-filled-1               good     98.4%   0.2%    100.0%  24/25    91.7%   398 ms    PASS
clean-filled-2               good     100.0%  0.0%    100.0%  32/32    100.0%  288 ms    PASS
clean-filled-3               good     100.0%  0.0%    100.0%  28/28    100.0%  317 ms    PASS
clean-filled-4               good     99.3%   0.5%    100.0%  31/33    100.0%  123 ms    PASS
clean-filled-5               good     100.0%  0.0%    100.0%  32/32    100.0%  130 ms    PASS
clean-filled-6               good     100.0%  0.0%    100.0%  26/28    100.0%  192 ms    PASS
clean-filled-7               good     100.0%  0.0%    100.0%  17/17    100.0%  147 ms    PASS
clean-filled-8               good     99.5%   0.4%    100.0%  30/32    100.0%  199 ms    PASS
clean-filled-9               good     97.1%   1.0%    99.9%   16/21    90.0%   293 ms    PASS
clean-filled-10              good     99.4%   0.5%    100.0%  28/32    100.0%  123 ms    PASS
clean-hatched-fine-1         good     96.5%   0.5%    92.8%   24/32    81.8%   359 ms    PASS
clean-hatched-fine-2         good     99.6%   6.2%    97.4%   31/33    83.3%   1052 ms   PASS
clean-hatched-fine-3         good     100.0%  10.2%   100.0%  27/28    100.0%  339 ms    PASS
clean-hatched-fine-4         good     100.0%  7.3%    100.0%  30/32    91.7%   289 ms    PASS
clean-hatched-fine-5         good     99.0%   0.8%    100.0%  14/16    100.0%  299 ms    PASS
clean-hatched-fine-6         good     99.1%   3.9%    100.0%  24/28    80.0%   290 ms    PASS
clean-hatched-fine-7         good     100.0%  5.7%    100.0%  32/32    100.0%  284 ms    PASS
clean-hatched-fine-8         good     98.0%   3.9%    99.3%   20/24    90.9%   276 ms    PASS
shaded-touching-1            good     100.0%  0.0%    100.0%  24/25    90.0%   122 ms    PASS
shaded-touching-2            good     100.0%  0.0%    100.0%  35/36    100.0%  155 ms    PASS
shaded-touching-3            good     100.0%  0.0%    100.0%  32/32    100.0%  192 ms    PASS
shaded-touching-4            good     96.6%   1.1%    100.0%  14/16    80.0%   198 ms    PASS
shaded-touching-5            good     99.1%   0.8%    98.4%   25/29    100.0%  110 ms    PASS
shaded-touching-6            good     100.0%  0.0%    100.0%  35/36    100.0%  202 ms    PASS
clean-filled-101-cap         good     99.7%   1.4%    100.0%  162/188  96.8%   1989 ms   PASS
clean-hatched-fine-102-cap   good     99.9%   0.7%    100.0%  152/184  95.6%   1978 ms   PASS
aggregate (26 plans)                  99.5%   1.5%    99.7%   945/1051 95.8%   (corners 89.9%)
aggregate gate: PASS
== Timing at the 4000 px cap (R-18/N-03, HARD) ==
fixture                      outcome  recall  FP      thick   corners  open    time      floors
clean-filled-101-cap         good     99.7%   1.4%    100.0%  162/188  96.8%   1989 ms   PASS
clean-hatched-fine-102-cap   good     99.9%   0.7%    100.0%  152/184  95.6%   1978 ms   PASS
== Synthetic noisy (R-19, HARD on behaviour) ==
fixture                      outcome  recall  FP      thick   corners  open    time      floors
clean-filled-201-noisy       good     99.6%   0.4%    100.0%  39/44    100.0%  144 ms    PASS
clean-filled-202-noisy       good     98.4%   1.3%    100.0%  30/36    100.0%  327 ms    PASS
clean-filled-203-noisy       good     99.4%   0.6%    100.0%  24/28    100.0%  262 ms    PASS
clean-filled-204-noisy       good     95.6%   2.3%    97.8%   20/24    85.7%   87 ms     PASS
clean-hatched-fine-205-noisy good     99.9%   15.7%   100.0%  15/17    100.0%  322 ms    PASS
clean-hatched-fine-206-noisy good     95.6%   9.0%    100.0%  29/37    92.3%   289 ms    PASS
shaded-touching-207-noisy    good     98.9%   0.8%    100.0%  25/36    100.0%  292 ms    PASS
shaded-touching-208-noisy    good     98.3%   1.7%    93.7%   20/28    78.6%   241 ms    PASS
light-fill-209-noisy         good     58.0%   3.2%    100.0%  4/32     46.2%   149 ms    PASS
clean-filled-210-noisy       good     76.2%   0.0%    94.6%   6/25     41.7%   538 ms    PASS
clean-filled-211-noisy-cap   good     99.5%   0.0%    100.0%  148/184  97.9%   2007 ms   PASS
aggregate (11 plans)                  95.8%   1.8%    99.4%   360/491  90.8%   (corners 73.3%)
== Synthetic outlined / coarse-hatched / light-fill (R-68, report only) ==
fixture                      outcome  recall  FP      thick   corners  open    time      floors
outlined-301                 good     82.4%   9.6%    91.6%   19/28    50.0%   195 ms    
outlined-302                 partial  67.0%   17.7%   89.5%   7/24     20.0%   377 ms    
outlined-303                 good     78.5%   6.3%    100.0%  9/20     40.0%   432 ms    
outlined-304                 good     92.5%   27.4%   100.0%  19/28    40.0%   485 ms    
outlined-305                 partial  62.7%   22.3%   76.7%   2/21     20.0%   407 ms    
outlined-306                 good     80.4%   25.3%   100.0%  7/20     27.3%   204 ms    
hatched-coarse-401           good     84.7%   15.9%   100.0%  23/32    53.3%   350 ms    
hatched-coarse-402           good     95.1%   20.5%   100.0%  20/29    50.0%   286 ms    
hatched-coarse-403           partial  84.1%   2.4%    99.8%   11/17    14.3%   307 ms    
hatched-coarse-404           good     100.0%  13.2%   100.0%  16/17    40.0%   433 ms    
hatched-coarse-405           good     74.7%   18.0%   89.2%   2/21     40.0%   301 ms    
hatched-coarse-406           good     81.9%   12.6%   100.0%  17/29    10.0%   441 ms    
light-fill-501               partial  61.9%   0.0%    100.0%  3/24     50.0%   387 ms    
light-fill-502               good     67.3%   0.0%    100.0%  11/25    58.3%   79 ms     
light-fill-503               good     62.4%   1.9%    100.0%  8/28     50.0%   91 ms     
light-fill-504               good     58.6%   20.4%   99.9%   7/33     5.6%    298 ms    
aggregate (16 plans)                  77.0%   14.9%   97.3%   181/396  35.9%   (corners 45.7%)
```

### 7.3 Notes for the coordinator

- Timing: 2.0 s median at the 4000 px cap (limit 5 s); S2 numbers in section 6 are unchanged (the per-component skeleton
  check adds one labeling pass, about 100 ms at 12 Mpx).
- R-68 numbers are modest where dimension-line pairs and title-block rules are 5-50 cm apart (they pair like a wall):
  outlined FP 6-27 %, recall 63-92 %. The user's plans are solid filled, so this was stopped at "reasonable".
- Clean-set weak spots left: `clean-hatched-fine-3` FP 10 % and `-205-noisy` FP 15.7 % (furniture outlines that survive as
  8 cm bands), `clean-filled-210-noisy` recall 76 % (1.0 cm/px, noise sigma 14, blur 1.5).
- `light-fill` stays at recall 58-67 % (report-only, below the R-19 0.6 target on one noisy plan; not gated).
- The synthetic fixtures changed (anti-aliasing, corner doors, domain solids), so old bench numbers are not comparable.
