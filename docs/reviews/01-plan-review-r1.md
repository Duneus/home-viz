# Plan review — round 1

- **Reviewed:** `docs/01-plan.md` (draft v1), checked against `docs/00-brief.md` (authoritative)
- **Stance:** independent reviewer. The user's decisions in the brief are fixed.
- **Date:** 2026-12-12

---

## 1. Verdict: **CHANGES REQUIRED** (targeted, no restructuring)

The plan follows the brief closely and is well structured, and most acceptance criteria can be measured. It has
no real contradictions with the brief. The only deviations add scope: a PDF page picker, where the brief says
"first page", and undo/redo as Must, which the brief allows.

It is **not yet executable by parallel implementers**, for three reasons:

- **Missing contracts between tracks.** Several milestones depend on contracts that are missing or ambiguous:
  - wall solids and joins;
  - which side a door opens to;
  - units before calibration;
  - GLB normalisation;
  - undo and live-sync boundaries.
- **A detection gate that tests the wrong thing.** The gate can be met on synthetic data the team generates
  itself while detection fails on the plans the user actually has. §4 also has algorithm gaps that break common
  real inputs on the default path.
- **Risky Musts.** A handful of Musts add risk without matching user value.

All of these can be fixed by editing the plan. Fix B1–B10, then a delta review (r2) of just those items is
enough.

**Keep these as they are:**

- **§2 conventions.** I verified the maths. Plan `(x, y)` maps to 3D `(x, ·, y)`, and `rotation.y = −θ` gives
  clockwise-positive rotation in the plan. The 3D top camera (looking down −Y, screen-up = −Z) matches the 2D view.
  glTF's +Z "front" coincides with the item front at plan +y.
- the two-step workspace;
- the propose → review → accept flow for detection, with detection thresholds in physical cm;
- outcome classification with a manual-drawing fallback;
- the §7 unhappy-path table and the §9 out-of-scope list.

---

## 2. Blocking issues

### B1. The wall geometry contract is missing, so every track will invent its own
**Problem.** Many parts of the system use wall geometry:

- 2D rendering (M2) and 3D extrusion (M4);
- detection output (M3);
- snapping, collisions and distance rays (M6);
- walk-mode collision (M8);
- export (M10).

§2 only defines a centre-line plus a thickness. These are undefined:
- **What counts as a join, and the solid shape at L/T/X junctions.**
  - R-26 demands "no visible gaps". Rectangles that are not extended leave notches at corners. Extended ones
    overlap: they are drawn twice in 3D, which shows under tint or transparency.
  - Worse, if snapping or collision uses a different solid than the renderer, items snap into visible corners.
- **"Swing left/right of a→b" in a y-down frame.** The usual maths normal (−d_y, d_x) points to the *visual
  right* here, so implementers will disagree.
- **What "hinge start/end" refers to.**
- **What happens to neighbours when a wall moves.** This covers joined or T-attached neighbours during a body
  drag, and which endpoint moves when a length is typed into the inspector.
- **Whether 3D shows door leaves or window glass.**
- **Which pixels the mapping uses.** §2 maps "image pixels", but calibration is stored in *working-raster* pixels.
  The working raster is the downscaled image (R-07) or the rasterised PDF page (R-08).

**Required change.** Add a "§2.1 Wall geometry" section that fixes the following:
- **(a) Joins.** A join is endpoints coincident within ≤ 0.5 cm (L/X). A T-attachment is an endpoint lying on
  another wall's centre-line within ≤ 0.5 cm; the host wall is not split.
- **(b) The solid rule.** Recommended:
  - L-joins are mitred along the line through the inner-face and outer-face intersections.
  - A T-attached wall is trimmed to the host's near face.
  - Free ends are square.
  - Nodes with 3 or more walls are resolved by intersecting faces sorted by angle.

  **One shared pure function** produces these solids. Every consumer uses it: 2D fill, 3D extrusion, collision,
  snap faces, distance rays and walk collision.
- **(c) Side convention.**
  - For d = b − a in plan coordinates, "left" is the visual left on screen, i.e. normal (d_y, −d_x).
  - Hinge "start" is the opening end nearer `a`.
  - The swing arc is centred on the hinge, has radius = width, and lies on the swing side.
- **(d) Edit semantics.**
  - Endpoint drags and body drags carry every endpoint joined to them, so neighbours stretch.
  - T-attached endpoints are re-projected onto the moved host along their own wall direction.
  - A typed length keeps `a` fixed and moves `b`.
- **(e) 3D openings** are holes only in v1, with no leaves or glass (or state otherwise).
- **(f) Pixel mapping.** §2 maps **working-raster** pixels to cm. Coordinates are continuous, with (0,0) at the
  raster's top-left corner.

### B2. The state before calibration and the scope of recalibration are under-specified
**Problem.** R-14 lets users draw walls before calibration ("lengths shown in px") and rescales them on first
calibration. Three things are undefined:

- The placeholder scale before calibration.
- How defaults are handled. Default thickness (12 cm), door width (80 cm) and window size are real-world values,
  but they would be multiplied by an arbitrary k.
- What units the inspector and measure tool show in that state.

R-13 also leaves gaps. It does not say that item positions are scaled in **all** layouts, even though calibration
is shared across layouts (R-59). It also does not say what happens when scaled values break constraints, such as
thickness > 100 cm or openings that no longer fit.

**Required change.**
- **(a) Nothing before calibration.** On image projects, before the first calibration only Calibrate, Pan and the
  plan display are available. Walls, openings, measure, detection, Furnish and export are all disabled. Persisted
  geometry is then always in cm. Delete "lengths shown in px" and "rescaled on first calibration" from R-14.
- **(b) One recalibration rule.** R-13 covers recalibration only, stated as one rule:
  - Plan-setup geometry is anchored to the image and scales by k. This covers wall endpoints, thickness, opening
    offsets and widths, and the project's default thickness.
  - Furniture positions are anchored to the image and scale by k about the origin, in every layout.
  - All heights, elevations and furniture W×D×H are real-world sizes and never scale.
- **(c) After scaling,** clamp thickness to [2, 100] cm and re-fit openings per R-25. List any clamped or deleted
  objects in the result toast.
- **(d) The confirm dialog** shows the change as a percentage. When |k − 1| > 10 %, it recommends re-running
  detection instead.

### B3. The detection gate is self-referential, and real fixtures have no source
**Problem.** R-18 is checked only on plans from the team's own synthetic generator. That generator will share the
algorithm's assumptions. The real samples have no gate and no stated source. So M3 can pass while detection fails
on the user's own plan, which is the product's core promise.

Two more things are undefined:
- Whether ground-truth walls run through door and window gaps. This shifts measured recall by the openings'
  share of wall length.
- Whether the "clean" set includes outlined and hatched variants. ≥ 90 % recall on outlined walls is not
  realistic.

**Required change.**
- **(a) Real plans from the user.** Get 3–5 plans from the user that they will actually use, including their own
  apartment, each with one known dimension. These become the primary acceptance fixtures. Keep them local, and
  git-ignore them if they can't be redistributed.
- **(b) Gate M3 on those plans.** With default parameters and a hand-drawn region of interest, the outcome must be
  something other than Failed on all of them. On the clean ones, require recall ≥ 80 % and false-positive length
  ≤ 15 %. These are proposed minimums: tune the numbers, but gate on them.
- **(c) Scope of R-18.** The R-18 thresholds apply only to the synthetic clean **filled and hatched** variants.
  Outlined plans get separate targets that don't gate.
- **(d) Ground truth.** Walls are continuous centre-lines that run through openings, as in the data model.
  Openings are scored separately.
- **(e) Annotating real fixtures.** Use a dev-only script (DB → fixture JSON). It is explicitly not a user-facing
  export, since the brief excludes JSON export. It needs M2, so gating on real plans happens at M3 integration, not
  "early in M3".

### B4. §4 has algorithm gaps that break common real inputs on the default path
**Required change: amend §4 with these fixes.**
- **(a) The plausibility check uses the ROI area.** The Failed rule allows 0.2–3 m of wall per m² of region, and
  the default ROI is the whole image. An apartment covering less than ~20 % of the sheet (because of title block,
  legend and margins) then reads as implausible, so the happy path ends in Failed. Compute the density over the
  bounding box of the detected mask or walls instead.
- **(b) There is no max-thickness filter on the mask.**
  - Shaded balconies, tiled bathrooms, neighbouring units and filled counters survive the opening step. They then
    skeletonise into false walls.
  - Per-segment thickness is *clamped* to [min, max], which hides the warning sign.
  - Fix: before skeletonising, remove regions thicker than ~1.5 × max thickness (a top-hat step). **Drop**, don't
    clamp, segments whose median thickness exceeds max.
- **(c) Hatched walls get erased.** Hatch strokes are thinner than min thickness, so the opening removes them,
  even though §4 claims the Filled mode covers hatched walls. Add a closing step, or binarise by local density,
  before the opening. The generator must include hatch spacings up to ~0.6 × wall thickness.
- **(d) Light or coloured fills fall out.** In the Sauvola branch, the 60 cm window is barely wider than the max
  thickness. The middle of a thick, light fill is therefore classed as background: above luma ≈ 135 for a 50 cm
  wall, or ≈ 190 for a 30 cm wall. The wall becomes two thin edge strips, which the opening step then deletes. This
  is common when partition walls are drawn lighter than load-bearing ones. Two fixes:
  - Widen the window to ≥ 2.5 × max thickness.
  - Add an optional "Pick wall colour" eyedropper to the dialog, taking one or more samples. When used, binarise
    by colour distance to the samples, with sensitivity as the tolerance.
- **(e) Skeleton ends stop short.** Skeletons end about T/2 short of free wall ends. Bridged opening widths
  therefore come out about T too wide, and walls end short. Extend free endpoints by T/2, clipped to the mask,
  before bridging and joining.
- **(f) Bridging without R-21.** If R-21 (Should) slips, step 7 must not bridge gaps. Otherwise every doorway is
  silently walled up, because unconfirmed suggestions are not rendered as holes.

### B5. R-20's re-run semantics are unsafe as written
**Problem.** "Replace only unedited auto walls inside the region" leaves four things open:
- **Region membership.** Walls that cross the ROI border.
- **Duplicates.** The new proposal re-detects a kept (edited) wall.
- **Broken joins.** Kept walls joined to walls that get replaced.
- **Openings.** Whether adding or confirming an opening counts as an edit. If it doesn't, a re-run silently
  deletes the user's doors.

**Required change.** Recommended: make re-runs after Accept **additive**.
- A region run proposes only segments that existing walls don't already cover. Drop any proposal whose
  centre-line lies within max(T/2, 5 cm) of an existing wall over ≥ 50 % of its length.
- New endpoints are joined to existing walls within the join tolerance. Nothing existing is ever deleted.
- Add multi-select for walls and openings (Shift+click and marquee) plus Delete in Plan setup, so the user can
  clear a bad area before re-running.
- Drop the auto→manual flip and the "will replace N / keep M" counts. A re-run *before* Accept still replaces the
  proposal (R-17).

If the author keeps replace semantics, R-20 must answer all four points above explicitly.

### B6. The rules for undo, autosave and live sync are incomplete and arrive too late
**Problem.**
- **Unclassified actions.** R-05 does not say whether these are undoable:
  - layout create and duplicate;
  - confirming or dismissing suggestions;
  - project settings;
  - library edits.
- **Layout boundaries.** It does not say whether history spans layouts, though recalibration and layout
  duplication do. Nor does it say what happens to history steps whose target is removed by an undoable delete.
- **Conflicting drag requirements.** R-54's "same frame" sync needs a drag in progress to be shared with the other
  view. But "one drag = one step" and autosave need that drag to stay *uncommitted*. Neither requirement says how
  both hold.
- **Timing.** Undo is scheduled in M2, yet M1 already ships calibration, which is undoable.

**Required change.** State the following in R-05/R-54:
- **(a) One history per project, over the whole project document.** It covers:
  - structure and calibration;
  - layouts: create, duplicate, rename and **delete**. A history over the whole document makes deletion undoable
    for free, so drop the delete-layout exception.
  - all placements;
  - project settings;
  - suggestion confirm and dismiss.

  Outside history, with confirm dialogs instead: project deletion, file operations (plan upload, GLB import) and
  the global library. ModelAsset garbage collection runs at startup only, so an undo in the same session never
  points at a deleted file.
- **(b)** Undoing or redoing a step that affects another layout first switches to that layout.
- **(c)** View state is never part of history. This covers selection, tool, zoom, camera, step, view mode and
  active layout.
- **(d)** One gesture is one step. Arrow-key nudges on the same selection within 1 s merge into one step. Esc
  during a gesture cancels it.
- **(e)** A gesture in progress is shared, temporary state that both views render every frame. It is committed to
  history and autosave only on release.
- **(f)** The store, history and autosave infrastructure ships in **M1**, before the calibration UI.

### B7. The GLB normalisation rules are ambiguous, and one heuristic misfires
**Problem.**
- **Rotation order.** `orientationFix (90° steps per axis)` is an Euler triple with no defined order. X-then-Y is
  not the same as Y-then-X, so the import preview and the placement renderer can disagree.
- **Which bounding box.** R-35 doesn't say that the prefilled and locked bbox is measured *after* the orientation
  fix. It also doesn't say how W/D/H map to model axes.
- **Changing orientation later.** Orientation is stored on a global asset, while placements snapshot W×D×H.
  Changing the orientation later therefore distorts existing placements in every project.
- **What import creates.** An asset, a library item or a placement: this is undecided.
- **File format.** `.gltf` files are accepted, but R-03 stores everything as `models/<uuid>.glb`.
- **The §7 "tall and thin ⇒ Z-up" heuristic misfires.**
  - A Z-up model read as Y-up is tipped onto its back: its displayed height is its real depth.
  - "Height > 3× both W and D" therefore almost never fires for misoriented furniture.
  - It *does* fire for correctly oriented slender items such as floor lamps and poles, and would tip them over.

**Required change.** In R-35/R-36, define the pipeline:
1. Load the default scene, and drop cameras and lights.
2. Apply the orientation. Store it as one of the 24 axis-aligned rotations: a quaternion or matrix built from
   button presses, each applied about a world axis.
3. Take the bbox of the *oriented* model (precise; skinned meshes in bind pose).
4. Recentre so the footprint centre is at the origin and min y = 0.
5. Scale per axis: X → W, Y → H, Z → D.

Also state:
- **Default orientation.** glTF's +Z front is the item front, so the default orientation is the identity.
- **Prefill and lock.** Prefill and lock-proportion ratios use the oriented bbox, and they update when the
  orientation buttons are pressed.
- **Immutability.** Orientation can't change once the asset is used; re-import to change it.
- **What import creates.** Import creates a ModelAsset and a LibraryItem (kind=model), and can optionally place
  it.
- **`.gltf` storage.** Pick one: store it as uploaded (`models/<uuid>.<glb|gltf>`) or convert it to `.glb`.
- **Inspector lock.** Lock proportions (on by default) also applies in the inspector for model placements.
- **The heuristic.** Delete the tall-and-thin auto-suggestion.

### B8. Data-model defects that M0 would build in
- **(a) Compare lineage.** `sourcePlacementId` points at the parent placement.
  - Comparing layout A with a grandchild C means walking the chain, and the chain breaks when the middle layout is
    deleted. That is a likely workflow: duplicate the latest variant, then prune older ones.
  - Replace it with `lineageId`. A new placement gets its own id. Duplicating a layout copies the id; add and
    Mod+D get a new one. Match layouts by equal `lineageId`.
  - Drop the "identical name + dimensions" fallback: it is ambiguous with, for example, four identical chairs.
- **(b) Default layout.** Create a default "Layout 1" together with the project, in M0. Placements (M5) need a
  layout, but layout CRUD (R-59) is in M9.
- **(c) Missing fields.** Some requirements use fields that §6 doesn't have:
  - default wall thickness (R-22);
  - dominant angle (R-22);
  - per-step plan opacity (R-26, while §6 has a single `planOpacity`);
  - camera and view restore (§5.1).

  Add these fields, or drop the requirements.

### B9. Internal contradictions and milestone gating
- **(a) Free floor area.** R-60 (Must) shows free floor area, but only R-61 (Should) defines it. Resolve this per
  the §4 ruling: both become Could.
- **(b) The M10 journey gate.** The §1.1 journey, which M10 uses as its gate, relies on Should features: the page
  picker, the door-swing warning, free floor area, walk mode and typed lengths. Mark those steps as optional; the
  M10 gate is the Must-only path.
- **(c) Measure tool timing.** M1's demo and R-11's acceptance criterion use the measure tool, but R-52 is in M6.
  Ship a basic measure tool without snapping in M1; snapping stays in M6.
- **(d) Recalibration timing.** R-13 is in M1, but walls and items only arrive in M2 and M5.
  - Deliver the rescale as a pure function in M1, with unit tests over synthetic documents. Its UI completes with
    M2 and M5.
  - R-14's Furnish gating arrives with the step tabs in M2.
- **(e) Parallelism.** The parallelism paragraph overstates how independent the tracks are. M6 needs M5 and M8
  needs M6, so track A sits idle during M5. State the real dependency graph:
  - The critical path is M0 → M1 → M2 → M5 → M6 → M8 → M10.
  - The M3 core, M4 (driven by fixture documents) and the procedural item builders can all start right after M0.

### B10. Scope: cut or demote features that add risk without matching value
Apply these priority changes (reasons in §4):

**Detection**
- **Outlined-wall mode:** Must → Should. Build it only after filled and hatched walls pass their gate. Promote it
  back to Must only if the user's plans (B3a) use outlined walls. Until then, "Auto" means Filled.
- **R-20 replace semantics:** make re-runs additive (B5).

**Arranging and warnings**
- **R-43:** → Should, flush abutment only. Alignment guides → Could.
- **R-49 outside-walls warning:** → Could.
- **R-61 free floor area** (plus its R-60 column and status-bar slot): → Could.

  Together with the R-49 change, this removes the polygon-union "interior" computation from the v1 Musts:
  - The Good/Partial detection outcome only needs a cycle check on the wall graph.
  - R-21's door-or-window guess should use evidence in the image instead of exterior/interior: two or more thin
    parallel lines spanning the gap means a window, otherwise a door.

**3D and measurement**
- **R-58 wall fading:** replace it with a "Cutaway walls" toggle that draws walls at about 100 cm (Should). Fading
  → Could.
- **R-52 measuring in the 3D top view:** cut it.

**Import, projects and layouts**
- **R-08 page picker:** → Could, since the brief says "first page".
- **R-09 blank project:** → Could. It goes beyond the brief and adds a no-calibration branch to every feature.
- **R-34 "apply library changes" and R-62 3D compare:** cut them.

---

## 3. Non-blocking suggestions

**Testing and milestone gates**
1. **Automated exit gates.** Give each milestone an automated exit gate: named Playwright scenarios taken from the
   §1.1 steps, plus unit and property tests for the pure modules. Keep "Demo" as the human check. Assign each §7
   row a priority and the milestone that owns the feature, instead of one catch-all sweep in M10.
2. **A testable R-30.** Replace "renders correctly" with a property test: for every catalog type at minimum,
   default and maximum size, all parts have positive size and fit within W×D×H. Align the minimum sizes too: R-30
   tests 20 cm while R-32 allows 1 cm. Also state that procedural geometry is derived only from W×D×H and colour,
   with no hidden per-type parameters such as headboard height.
3. **A measurable N-01.**
   - Script a 5-second drag and require p95 frame time ≤ 20 ms on the user's machine.
   - Unify the warning-computation budget: R-50 says 16 ms per frame, N-01 says 4 ms.
   - Reword R-54's "same frame" as "both views render from the same store update" (B6e), which can be tested.

**Local-only and tooling traps (R-04 / N-06)**
4. **pnpm 10 and better-sqlite3.** pnpm 10 skips dependencies' install scripts by default. better-sqlite3's build
   must be allow-listed (for example in `pnpm.onlyBuiltDependencies`). Otherwise installs succeed but leave no
   native binary.
5. **Hidden CDN fetches.**
   - drei's `useGLTF` loads the Draco decoder from a CDN by default.
   - `<Environment preset>` downloads HDRIs.
   - pdf.js needs its worker, cMaps and standard-font data served locally.

   Add an end-to-end assertion that fails on any request to a host other than localhost.

**Limits and performance**
6. **Decode cap.** "Decoded > 400 MP" doesn't work as a browser limit: it is about 1.6 GB of RGBA and contradicts
   N-04. Instead:
   - cap images at about 150 MP;
   - read the dimensions from the file header before decoding;
   - decode and downscale off the main thread.
7. **Detection hand-off.** R-15's "no frame > 50 ms" is only reachable if the worker fetches and decodes the working
   raster itself. A main-thread `getImageData` on an 8000 px raster alone can take hundreds of ms. Flag this for
   the architecture phase.
8. **Browser matrix.** Chrome, Safari and Firefox were an assumed default in the brief, not a user decision. Make
   the user's main browser the Must target and smoke-test the other two as Should, or ask the user.

**UX details**
9. **Shortcut collisions.**
   - The digits for typing a wall length (R-22) collide with the 1/2/3 view keys.
   - W/A/S/D in walk mode collide with W (wall tool) and D (door tool).

   Define modal capture: while a wall chain is active, it takes digits and Enter. Walk mode takes every key except
   Esc.
10. **Trackpad gestures.** On macOS, two-finger scrolling arrives as wheel events, so R-28 as written makes
    scrolling zoom. Use Figma's convention:
    - pinch (ctrl+wheel) zooms;
    - two-finger scroll pans;
    - a mouse wheel zooms.

    Also define what 100 % zoom means (1 working-raster px per CSS px).
11. **Detection dialog.** Put sensitivity, thickness bounds and wall style under "Advanced". The default path is:
    choose a region, optionally pick the wall colour, then Run.
12. **3D picking.** Say that picking in 3D selects items only (in Furnish). Walls and openings are edited in 2D
    only.
13. **Opening clamping.** Clamp openings to the wall's *clear* length: the centre-line length minus the
    half-thicknesses of joined walls. Otherwise openings poke into corners.
14. **Front tick.** Draw a front tick on every 2D footprint; otherwise rotation is invisible for plain boxes.
15. **Non-colliding items.** `collides = false` should exclude an item from *all* warnings, including wall and door
    swing, not just item–item collisions.
16. **Thumbnails.** Make the project thumbnail the downscaled plan raster, created at import. That is
    deterministic. "Last 2D view" needs an offscreen render plus rules for when to refresh it.
17. **Smaller cuts.**
    - Drop R-33's "nudged to a free spot", or define the search.
    - Move "Re-link missing file" to Could.
    - Move two-tab detection to Could.
    - Changing the default wall height should affect new walls only, with an "Apply to all walls" action.

**Milestones and hand-off to architecture**
18. **Earlier exports.** Move CSV and 2D PNG export to right after M6, and 3D PNG export to right after M4. They
    are Musts in the brief and shouldn't be squeezed into the last milestone.
19. **Multiple 2D renderers.** The 2D renderer must support several instances at once: the two compare panes and
    the offscreen export. Flag this for the architecture phase.
20. **3D distance labels.** Make R-56's distance labels in 3D a Should. In split view, the 2D pane already shows
    them.
21. **meshopt support.** In R-38, support meshopt compression (`EXT_meshopt_compression`) alongside Draco. It is
    common in optimised GLBs, and its decoder is a single bundled file.

---

## 4. Rulings on the debatable points

| Point | Ruling | Reason |
|---|---|---|
| Undo/redo as Must (R-05) | **Keep Must**, bounded per B6; infrastructure in M1 | A drag-heavy editor with multi-entity operations (Accept, recalibration, cascading deletes) needs it. It is cheap if built into the store from day one and expensive to add later. |
| Recalibration scales item positions (R-13) | **Keep**, applied to all layouts, with clamping (B2) | It is the only option that keeps furniture in the same place relative to the rescaled walls. Fixed positions would drift by (k − 1) × distance from the origin. |
| Detection requires calibration | **Keep** | Physical (cm) thresholds are the main source of robustness, and calibration is a 10-second step already on the happy path. |
| Outlined-wall support | **Change** to Should; Must only if the user's plans use outlined walls | Matching pairs of parallel lines is the biggest false-positive risk for the least common style. Manual drawing covers it. |
| GLB per-axis scaling to W×D×H | **Keep**, with lock proportions on by default in the dialog *and* the inspector | Footprint, collisions and CSV must equal the entered dimensions exactly. Locking by default prevents accidental distortion. |
| Placements as snapshots | **Keep**; cut "apply library changes" | No cascades and no side effects across projects, and it fully satisfies "reusable library". |
| Door-swing clearance (R-48) | **Keep as Should**; remove it from the Must journey | It serves the stated goal ("door still opening") directly and is cheap to add to the collision engine. |
| Outside-walls warning (R-49) | **Change** to Could | Low value, since it is visible at a glance. It needs a robust interior polygon, which is fragile on imperfect walls; false warnings erode trust in the Warnings panel. |
| Free floor area (R-61, and the R-60 column) | **Change** to Could | Not requested, depends on the same fragile interior calculation, and currently contradicts R-60. |
| Wall fading (R-58) | **Change** to a "Cutaway walls" toggle (Should); fading to Could | Solves the same occlusion problem with trivial code and no transparency-sorting risk. |

Other rulings (points the author didn't flag):

| Point | Ruling | Reason |
|---|---|---|
| R-43 item–item snapping and alignment guides (Must) | Should, flush abutment only; guides to Could | Not in the brief, and guides risk making snapping feel "sticky". Abutment is cheap and useful, for example for runs of kitchen cabinets. |
| R-20 replace-on-re-run | Additive re-run (B5) | Removes the duplicate-wall, lost-door and broken-join failures. |
| R-60 compare with difference highlighting | Keep, using `lineageId` | This is what "compared" means beyond two screenshots side by side. |
| R-52 measuring in the 3D top view | Cut | The 2D measure tool covers it. |
| R-08 PDF page picker | Could | The brief says "first page". |
| R-09 blank project | Could | Goes beyond the brief and adds a branch to every feature. |
| R-57 walk mode | Keep as Should | The brief calls walk mode optional. |
