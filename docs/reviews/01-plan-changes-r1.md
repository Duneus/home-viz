# Plan changes — round 1 (response to `01-plan-review-r1.md`)

Plan revised in place: `docs/01-plan.md` is now draft v2. Requirement IDs are stable. Cut requirements are marked
**Removed**, and new ones start at R-67.

## Blocking issues

- **B1 Wall geometry contract**:
  - New §2.1 covers (a) joins and T-attachments, (b) the solid rule as one shared function, (c) the
    left/swing/hinge convention, (d) edit semantics and (e) holes-only 3D openings.
  - §2 now maps working-raster pixels.
  - R-23, R-24, R-26, R-42, R-47 and R-53 reference §2.1.
- **B2 Calibration state and scope**:
  - R-14: only Calibrate, Pan and the plan display are available before calibration. The px-length drawing
    is removed.
  - R-13 is now one rule: it applies to all layouts, clamps, re-fits openings, lists what changed in a toast,
    and shows a % change with advice when |k − 1| > 10 %.
- **B3 Detection gate**:
  - R-18 now covers only synthetic clean filled and hatched plans, with ground truth through openings.
  - New R-67: `samples/plans/` with per-plan `.json`. Hard gate when plans are present, soft report when
    none are.
  - §4.6 defines the fixtures and a dev-only DB→fixture script, with gating at M3 integration.
- **B4 Algorithm gaps** (§4.1–§4.5):
  - Density is measured over the bbox of the output walls.
  - Over-thick regions are removed with a top-hat step, and over-max segments are dropped instead of
    clamped.
  - A hatch-closing step runs before the opening step.
  - The Sauvola window is widened to ≥ 2.5 × max thickness, and a colour-eyedropper path is added (R-16).
  - Free ends are extended by T/2.
  - Gaps are bridged only if R-21 ships.
- **B5 Re-run semantics**:
  - R-20 is rewritten as an additive re-run with duplicate suppression and joins to existing walls. Nothing
    existing is deleted.
  - Multi-select of walls and openings plus Delete is added to R-23.
  - The auto→manual flip is dropped (§4.7, §6 `source` = provenance).
- **B6 Undo, autosave and sync**:
  - R-05 (a)–(f): one history per project document, layout switching on undo, view state excluded, gesture
    granularity, transient gesture state, infrastructure in M1.
  - R-02 and R-54 are aligned with this. Layout delete is undoable (R-59).
- **B7 GLB normalisation**:
  - R-35 defines the pipeline (24-rotation quaternion → oriented bbox → recentre → X→W, Y→H, Z→D), with
    prefill and lock from the oriented bbox.
  - Import creates a ModelAsset + LibraryItem.
  - `.gltf` files are stored as uploaded (R-03).
  - R-36: orientation is immutable after import. The tall-and-thin heuristic is removed from §7.
- **B8 Data model**:
  - `lineageId` replaces `sourcePlacementId`, and the name fallback is dropped (R-60, §6).
  - The default layout is created with the project in M0 (R-01).
  - §6 adds defaultWallThicknessCm, dominantAngleDeg, the per-step plan opacities and viewState.
- **B9 Contradictions and gating**:
  - Free floor area is Could (R-60, R-61).
  - §1.1 tags optional steps, and M10 gates on the Must-only path.
  - A basic measure tool ships in M1 (R-11, R-52).
  - The rescale is a pure function in M1, with its UI in M2 and M5 (R-13). Furnish gating comes in M2
    (R-14).
  - §10 states the real dependency graph and critical path.
- **B10 Scope**:
  - Outlined walls move to new R-68 (Should, auto-promoted to Must when a sample is tagged outlined).
  - R-43: Should, flush abutment only.
  - R-49 and R-61: Could.
  - R-58: the cutaway toggle is Should; wall fading is Could.
  - R-52: the 3D top-view measure is cut.
  - R-08 page picker and R-09 blank project: Could.
  - The R-34 "apply library changes" clause is cut, and R-62 is Removed.
  - R-21 guesses door vs window from image evidence.

## Debatable-point rulings

All rulings are applied as given: undo stays Must; the item-position rescale and calibrate-before-detect stay;
GLB per-axis scaling keeps lock proportions (dialog and inspector); snapshots stay; door swing stays Should.

## Non-blocking suggestions taken

| # | Change | Where |
|---|---|---|
| 1 | Per-milestone automated gates; each §7 row gets a priority and owning milestone | §10, N-09, §7 |
| 2 | R-30 property test; min sizes aligned with R-32; geometry derived only from W×D×H and colour | R-30, R-32 |
| 3 | N-01 measured as a scripted drag with p95 ≤ 20 ms; 4 ms warning budget; same-store-update sync | N-01, R-50, R-54 |
| 4–5 | pnpm 10 `onlyBuiltDependencies`; no-CDN list; end-to-end no-external-request test | R-04, N-06, §11.1 |
| 6 | 150 MP cap, header-first check, decode off the main thread | R-07 |
| 7 | Worker decodes the raster itself | R-15, §11.1 |
| 8 | User's main browser (Chrome assumed) is Must; the others are smoke tests | N-07 |
| 9 | Modal key capture | §5.3, R-22, R-57 |
| 10 | Figma-style trackpad convention; 100 % zoom defined | R-28 |
| 11 | Advanced section in the detection dialog | R-16 |
| 12 | 3D picks items only | R-56 |
| 13 | Openings clamped to the clear span | §2.1b, R-24 |
| 14 | Front tick on footprints | R-32 |
| 15 | `collides=false` excludes the item from all warnings | R-32 |
| 16 | Thumbnail from the plan raster | R-01 |
| 17 | Nudge-to-free-spot dropped; re-link and two-tab handling are Could; default height affects new walls only | R-33, §7, R-22 |
| 18 | 3D PNG export in M4; CSV and 2D PNG in M6 | R-63–R-65, §10 |
| 19 | Multiple 2D renderer instances flagged | §11.1 |
| 20 | Distance labels in 3D are Should | R-56 |
| 21 | meshopt support | R-38 |

---

# Round 2 (response to `01-plan-review-r2.md`) — plan is now v3, signed off

## Blockers

- **R2-1 Gap bridging as Must**:
  - R-21's core is now Must: gap bridging, suggested openings (`status=suggested`, dashed, not holes), and
    confirm/dismiss. The default type is door.
  - Only the image-evidence door/window guess stays Should.
  - The "if R-21 is not shipped" clauses are removed from R-21 and §4.3 step 7. §1.1 step 5 is updated to
    match.
- **R2-2a Over-thick removal**:
  - §4.2 step 2 is now a white top-hat, `mask − opening(mask, disk ⌀ 1.5 × max)`. It never removes whole
    components or only the eroded core.
  - The same-tone limitation is stated, and R-19 suggests picking the wall colour for that case.
  - §4.6 adds synthetic variants with shaded/tiled areas touching walls (≥ 5 in the gated set), and R-18
    includes them. A matching risk row is in §11.
- **R2-2b Hatching**:
  - The §4.1 step 4 closing is limited to fine hatching (≈ 2 px / 3 cm) and is not enlarged.
  - R-18 gates clean filled and **finely** hatched plans only.
  - Coarse hatching moves to R-68 (band pairing that ignores strokes inside a band; synthetic results
    reported only). Real coarse-hatched plans still gate via R-67, and the new `hatched-coarse` tag promotes
    R-68 to Must.
  - The §4 scope line now reads "finely hatched".

## Clarifications (r2 §4)

| # | Change | Where |
|---|---|---|
| 1 | A step that touches several layouts switches layout only if it doesn't touch the active one | R-05(b) |
| 2 | View state is persisted (debounced), outside history | R-05(c), R-02 |
| 3 | The no-overlap rule applies to joined walls only; unjoined crossings and duplicates may overlap | §2.1(b) |
| 4 | Near-collinear fallback at nodes of 3+ walls; clear length subtracts the largest half-thickness | §2.1(b) |
| 5 | Alt+drag on an endpoint handle detaches that endpoint | §2.1(d) |
| 6 | Walk mode: windows block movement; doors and passages don't | R-57 |
| 7 | R-66 file-name rule ships with the 3D PNG in M4 | R-66, §10 M4 |
| 8 | Bed default H = 100 (total incl. headboard); mattress top at 50 % of H | R-30 |
| 9 | Ground truth carries colour samples; the ROI for hand-traced projects is the wall bbox + 50 cm; the dump script saves the working-raster PNG | §4.6 |
| 10 | Default thickness and dominant angle are set on the first Accept only | R-22, §4.3, §4.7 |
| 11 | Drag labels show in the 2D view for drags started in either view; the journey checks them in 2D | R-51, §1.1 step 8 |

The coordinator action in r2 §5 (asking the user for real plans for `samples/plans/`) is outside the plan and still
open.
