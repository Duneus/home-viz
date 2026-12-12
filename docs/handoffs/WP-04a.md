# WP-04a hand-off: synthetic generator, ground truth, metrics, bench CLI

Branch `worktree-agent-afc901d3c003395f6` (from integration commit 8c115ab). Commands were run with Node 24.

## 1. What was built

All inside `packages/detection/{src/synth,src/bench,tools,test}` (plus two tsconfig lines, see deviations).

**Generator (`src/synth`)**
- `generatePlan(SynthOptions)` in `generate.ts`: seeded (`rng.ts`, mulberry32 + `seedFor`), pure, deterministic.
  Output is `{image, truth}`; the ROI is the whole raster, world cm = raster px x cmPerPx.
- `layout.ts`: apartment wall graphs. Building area is split into units (60 x 40 m plans become a grid of up to
  15 x 11 m units), each unit recursively split into rooms (guillotine cuts, >= 100 cm apart so no sliver walls);
  optional L-shape (one corner room removed); leaf-room edges become walls (exterior thickness 20-30 cm, interior
  8-14 cm), merged into maximal straight walls (T and X junctions kept as GT nodes/tees); 0-2 45 degree chamfer
  walls; doors/windows/passages placed in free wall intervals (door 75-100, window 100-180, passage 90-130 cm);
  shaded rooms and a balcony for `shaded-touching`. Wall `a`/`b` direction is randomized so the offset convention is
  actually exercised.
- `solids.ts`: the **domain seam**. `wallSolids` (plain rectangles, joined ends extended by t/2) and `openingGaps`
  are the only things to switch to `computeWallGeometry` once WP-01 lands; `drawWalls.ts` takes the polygons.
- `drawWalls.ts` (filled / light-fill / fine hatch / coarse hatch / outlined), `decor.ts` (door leaf + arc, window
  line-triples, room labels as random glyph strokes, furniture outlines, dimension lines with ticks and a chain,
  title block with scale bar and north arrow, shaded/tiled areas, balcony), `raster.ts` (scanline fill, thick lines,
  arcs, erosion, Gaussian blur, noise, rotation).
- Fine hatch: diagonal pitch chosen so perpendicular stroke spacing <= 2.8 cm; such plans get a scale <= 1.5 cm/px.
  Coarse hatch spacing is 0.4-0.6 x interior thickness. Noisy: rotate 0-3 degrees (ground truth rotated with the
  image), blur, Gaussian noise in `generatePlan`; JPEG q=60 in `tools/jpeg.ts`.
- Sets in `sets.ts`: `GATED_SET` 26 (10 filled, 8 fine-hatched, 6 shaded-touching, + the 2 timing plans),
  `TIMING_SET` 2 (filled and fine-hatched, 60 x 40 m at 1.5 cm/px = 4000 x 2667 px), `NOISY_SET` 11 (one at the cap),
  `REPORT_SET` 16 (6 outlined, 6 coarse-hatched, 4 light-fill).

**Bench (`src/bench`)**
- `groundTruth.ts`: `GroundTruthFile` + zod `GroundTruthFileSchema`/`parseGroundTruth` (compile-time equality with the
  interface; openings must reference an existing wall).
- `metrics.ts`: `computeMetrics`, `aggregateMetrics`, `sampleSegment`, `cornerRate`, `openingRecall`, `intervalIoU`,
  implemented exactly per A§9.4 (2 cm samples carrying their cell length, `max(5, t/2)` + 10 degree match rule,
  thickness `max(3, 0.3 t)`, corners from angular arm gaps in [30, 175] degrees, join radius `max(15, t_max)`, opening
  IoU >= 0.5 with the centre convention). `topology.ts` has `junctionsOf`/`cornersOf` (see deviations).
- `thresholds.ts` (all numbers, `REAL_GATE`), `gates.ts` (`evaluateGates`, `hardFailures`), `report.ts`
  (`formatReport`), `runner.ts` (`runFixture`, ROI crop, scoring), `oracle.ts` (`makeOracleDetector('oracle' |
  'jittered' | 'broken')`, the trivial test-hook detectors).
- `tools/`: `bench.ts` (`pnpm bench [--set gated|timing|noisy|report|real|all] [--json out] [--detector
  real|oracle|jittered|broken]`, `HVM_BENCH_TIME_FACTOR`, writes `packages/detection/bench-results/latest.json`, exit 1
  on any hard failure), `synth-dump.ts` (`pnpm synth:dump [--variant v] [--seed n] [--noisy] [--set s] [--out dir]`,
  default `packages/detection/fixtures/synthetic/`), `build.ts`, `png-io.ts`, `jpeg.ts`.

## 2. DoD checklist

| Item | Result |
|---|---|
| Metric unit tests on all hand-made cases (missing wall, extra wall, 6 cm offset, 11 degree skew, joined vs unjoined corner, X node, collinear continuation, opening IoU) | PASS (`test/metrics.test.ts`, 21 tests) |
| Bench runs end to end with a trivial detector and reports/gates correctly | PASS. `pnpm bench --detector oracle`: every hard gate PASS (~10 s for `all`). `jittered`: PASS with FP 1.3 %. `broken`: per-plan and aggregate failures, exit 1. Gate logic is also unit tested (`test/bench.test.ts`: per-plan floors, aggregate, ROI offset, timing median of 3 and factor, noisy behaviour gates, throwing detector). |
| Real-plan gate prints SOFT with an empty `samples/plans/` | PASS: `real-plan gate: SOFT (no samples)` (`test/tools.node.test.ts` runs the CLI); a missed real plan prints MISS and never fails while `REAL_GATE` is soft; flipping to hard is tested. |
| 3 synthetic dumps eyeballed | PASS. `docs/handoffs/wp04a/`: `clean-hatched-fine-1.png`, `shaded-touching-2.png`, `clean-filled-4-noisy.png` (+ `.json` truth). I viewed all three (and `clean-filled-1`, `shaded-touching-1` during development): walls with openings, door arcs, window triples, labels, furniture, dimension lines, title block, balcony/tiled bath shading, rotated JPEG-noisy plan all look like plausible floor plans. |
| `pnpm typecheck` / `lint` / `test` | PASS (detection: 5 files, 76 tests; whole repo 13 files, 149 tests). |

## 3. Deviations and ambiguity choices

1. **Own topology instead of `buildTopology`.** `buildTopology` and all of `geom` are stubs until WP-01, so
   `bench/topology.ts` implements the same rules (0.5 cm node, tee on interior) locally; the metrics only use its
   `Junction` type. Swap it for an adapter over the domain function when WP-01 lands. Detected walls must therefore
   coincide to <= `JOIN_TOLERANCE_CM` (0.5) to count as joined, which matches the contract in A§5.3 `joinCorners`.
2. **[SUPERSEDED by coordinator commit 837f47f: detector output is ABSOLUTE world cm; the bench no longer adds the ROI origin.]** **ROI offset convention (cross-WP).** `runDetection` receives only the ROI crop, so its world coordinates are
   relative to the crop. The bench adds `roiPx.{x,y} x cmPerPx` before scoring. Synthetic plans use the whole raster as
   ROI (offset 0), but WP-04b and WP-21 must agree: **detector output is ROI-relative world cm**.
3. **tsconfig:** `test/**/*.node.test.ts` is excluded from `tsconfig.json` and included in `tsconfig.tools.json`
   (these tests spawn the CLI and need Node types; the pure tsconfig has `types: []`).
4. Aggregate counts a throwing detector as "nothing detected" (recall 0) so a crash cannot make the aggregate look
   better; the per-plan check also fails.
5. Generator draws the plan at working resolution with centre-sampled polygon fills (no anti-aliasing) except for the
   noisy variants (blur). Wall solids are rectangles until WP-01 (corners/tee junctions are exact for the
   orthogonal case; 45 degree chamfer ends overlap slightly into the host wall).
6. Interior and unit-party walls share one thickness per plan; chamfers use the interior thickness.
7. Dimension-line digits, room labels and the legend are random glyph strokes (not real text): they have text-like
   stroke width, height and density, which is what the detector must reject.

## 4. Wiring requests / contract change requests

- None for contracts. WP-04b: use `pnpm bench` (hard gates) and `pnpm bench --set gated --json ...` while tuning;
  `--detector real` is the default, which currently reports `not implemented: runDetection (WP-04b)` for every plan.
- Coordinator: the root `README`/A§9.8 could mention `--detector` and `HVM_BENCH_TIME_FACTOR`; both are CLI-only.

## 5. Known issues / TODOs

- Switch `solids.ts` to the domain wall solids after WP-01 (one function), and `topology.ts` to `buildTopology`.
- Thresholds are the A§9.4 initial values. With a real detector the shaded-touching plans at 2.5 cm/px (interior walls
  ~3 px) may be the hardest; scale range [0.8, 2.5] is as specified.
- The title block is placed bottom-right; an entrance door on the bottom wall can sit next to it (cosmetic).
- Timing numbers of the bench with the oracle are 0 ms by construction; real timings come with WP-04b.

## 6. Spike results

None (WP-04a owns no spike).
