# Home Viz Maker — Product Plan

Status: **v3 — signed off** (revised after reviews r1 and r2; see `reviews/01-plan-changes-r1.md`). Input: `00-brief.md`
(user decisions are fixed). This document defines *what* the product does and how we know it works. Code
structure and module design come in the architecture phase.

Requirement IDs are stable across revisions: cut requirements keep their ID marked **Removed**, and new
requirements are numbered from R-67 onwards.

---

## 1. Product goal

Let one person, on their own machine, turn a picture of an apartment floor plan into a to-scale 2D/3D
model and try out furniture arrangements quickly and accurately enough to make real decisions
("does a 200 cm sofa fit on this wall with the door still opening?").

Success means: from a clean floor plan PDF to a furnished 3D view in **under 15 minutes**, with every
placed item's dimensions trusted to **±1 cm** relative to the calibrated plan.

### 1.1 Primary user journey (happy path)

Steps tagged *[Should]* / *[Could]* are optional. The **Must-only path** (all untagged steps) is the M10
acceptance gate.

1. **Create project**: Home screen → "New project" → name it → workspace opens with an empty "Layout 1".
2. **Upload plan**: drop a PNG/JPG/WebP/PDF onto the workspace. PDFs use page 1, with the notice "Using
   page 1 of N" (*[Could]* page picker). The plan appears fit-to-view.
3. **Calibrate scale**: Calibrate tool → click both ends of a known dimension (e.g. a 420 cm wall), type
   `420`, Enter. The status bar shows `1 px = 0.84 cm`. Check it with the measure tool.
4. **Auto-detect walls**: "Detect walls" → drag a region box around the drawing (to exclude the legend and
   title block) → (optionally pick the wall colour) → Run. Proposed walls overlay the plan; low-confidence
   ones are orange. **Accept**.
5. **Fix walls, add doors/windows**: delete a false wall, drag a corner to close a gap, draw a missing
   partition (*[Should]* type its exact length), place doors and windows, and confirm or dismiss the
   suggested openings. The 3D pane (split view) updates live.
6. **Furnish**: switch to step "2 Furnish" and rename "Layout 1".
7. **Add items**: drag "Sofa" from the catalog and set 210×95×85; add a custom box "Piano 150×60×120";
   upload `armchair.glb`, enter 80×85×90, fix its orientation in the preview, place it from the library.
8. **Arrange**: drag in 2D or 3D. Items snap flush to walls, distance-to-wall labels show in the 2D view
   while dragging (for drags started in either view),
   R rotates 90°, and collisions get a red outline (*[Should]* door-swing warning). Measure a walkway.
9. **Compare variants**: duplicate the layout → rearrange → Compare: side by side with differences
   highlighted.
10. **Export**: PNG of the 2D plan (scale bar, legend), PNG of the 3D view, CSV of the item list.
11. *[Should]* **Walk**: first-person walk mode through the apartment.

---

## 2. Conventions (units, coordinates, rotation)

- **Units**: all persisted lengths are **centimetres** (float). The UI shows integers, or 1 decimal for
  calibration and the measure tool. Inputs accept plain numbers (cm) or an `m` suffix (`1.6m` → 160).
  Angles are in **degrees**.
- **Pixel space**: all pixel coordinates (calibration points, detection output, ROI) refer to the **working
  raster**: the downscaled image (R-07) or the rasterized PDF page (R-08). Coordinates are continuous, with
  (0,0) at the raster's top-left **corner** (pixel `i` spans [i, i+1)).
- **2D world (plan) coordinates**: origin = the working raster's top-left corner; **+x right, +y down**.
  Working-raster point `(u, v)` maps to world `(u·s, v·s)`, where `s` = cm/px from calibration. Blank
  projects (R-09, Could) use the same axes with no image.
- **Rotation**: `rotationDeg` ∈ [0, 360), **positive = clockwise as seen in the 2D view**, about the
  footprint centre.
- **Item local frame**: width `W` along local x, depth `D` along local y, height `H` up. At rotation 0 the
  item's **front faces +y** (down the screen). Position `(x, y)` = footprint centre. `elevation` = height of
  the item's bottom above the floor (default 0).
- **3D mapping**: Three.js **Y-up**, scene unit = **1 m** (matches glTF). Plan `(x, y)` cm →
  3D `(x/100, elevation/100, y/100)`. Plan rotation θ → `rotation.y = −θ` (radians). The 3D top camera looks
  down −Y with screen-up = −Z, so it matches the 2D view. glTF's +Z "front" is the item's front (plan +y).

### 2.1 Wall geometry (shared contract)

A wall is a centre-line `a→b` plus `thickness` (symmetric about the centre-line) and `height`.

**(a) Joins.**
- **L/X join (node)**: two or more wall endpoints coincident within ≤ 0.5 cm. On commit, coincident
  endpoints are written with exactly equal coordinates.
- **T-attachment**: an endpoint lies on another wall's centre-line (between its endpoints) within ≤ 0.5 cm.
  The host wall is **not** split.
- Anything else is a **free end**.

**(b) Solid rule.** Each wall's plan solid is the band between its two faces (centre-line offset by
±thickness/2), closed by end caps:
- **Free end**: square cap through the endpoint.
- **Node with 2 walls (L)**: each face is extended or trimmed to its intersection with the matching face of
  the other wall (inner with inner, outer with outer). The cap is the line through those two points (a
  mitre), which also works for unequal thickness. Near-collinear pairs (Δangle < 1°) use a square butt cap
  at the node. Acute joins (< 15°) limit the mitre point to ≤ 3 × thickness from the node, then square off.
- **Node with ≥ 3 walls**: sort the walls by angle around the node. Each wall's left face is intersected
  with the right face of its angular neighbour on that side, and vice versa. The cap is the polyline through
  the two intersection points and the node. Neighbours that are near-collinear (Δangle < 1°, parallel faces)
  use the same square butt fallback as 2-wall nodes, and acute pairs use the same mitre limit.
- **T-attached end**: the cap is trimmed to the host's near face. The host's solid is unchanged.
- Solids of **walls joined to each other** (L/T/X) **must not overlap** (beyond 0.01 cm) and must leave
  **no gap**. Unjoined walls that cross or partly duplicate each other may overlap; this is allowed and not
  corrected.
- **Openings** cut the solid over the plan interval `[offset − width/2, offset + width/2]` along the
  centre-line (full thickness) and the vertical interval `[sill, sill + height]` (doors and passages:
  sill = 0).
- **One shared pure function** derives, from walls and openings, each wall's plan polygon, opening cuts,
  face segments and **clear length**. Every consumer uses it: 2D fill, 3D extrusion, detection review
  overlay, snapping faces, collisions, distance rays, walk-mode collision and export.
- **Clear length** = centre-line length minus, at each end, the **largest** half-thickness among the walls
  joined or hosting at that end (not their sum). Openings are clamped to the clear span.

**(c) Side convention.** For `d = b − a` in plan coordinates (y down), **left** is the visual left on
screen when facing along `d`: normal `(d_y, −d_x)`. Example: a wall from (0,0) to (100,0) has its left side
up on screen. A door's `swing` (left/right) is the side its leaf opens into. `hinge = start` means the hinge
is at the opening end nearer `a`. The swing arc is centred on the hinge, has radius = opening width, lies
on the swing side, and runs from the closed position (along the wall) to the open position (perpendicular).

**(d) Edit semantics.**
- Dragging an endpoint or a wall body moves every endpoint joined to the moved endpoints, so neighbours
  stretch.
- **Alt+drag** on a selected wall's endpoint handle moves only that wall's endpoint, which detaches it from
  the join (Alt also disables snapping, so it isn't re-joined on release).
- T-attached endpoints on a moved host are re-projected onto the host along their own wall's direction.
  If the projection misses the host's extent, the attachment breaks and the endpoint stays put.
- Typing a length in the inspector keeps `a` fixed and moves `b` along the wall's direction; joined
  neighbours at `b` follow.

**(e) 3D openings** are **holes only** in v1: no door leaves, no window glass or frames.

---

## 3. Requirements

Priority: **Must** = v1 demo; **Should** = v1 unless it slips; **Could** = only if cheap. "AC" = acceptance
criteria. "Mod" = Cmd on macOS, Ctrl elsewhere.

### 3.1 Projects & persistence

- **R-01 (Must) Project CRUD.** Create (name 1–80 chars), rename, delete (confirm dialog naming the
  project; removes its rows and plan files). **Creating a project also creates "Layout 1".** The list is
  sorted by last modified; the thumbnail is the plan raster downscaled to ≤ 400 px, generated at import
  (placeholder before a plan exists). AC: the list survives a browser reload.
- **R-02 (Must) Autosave.** Every **committed** change (see R-05d/e) is persisted within 1 s (debounced).
  There is no Save button. View state (R-05c) is persisted the same way, outside history. The header shows `Saving…` / `Saved` / `Not saved — retrying`. AC: reloading
  within 2 s of a change shows the change. If the server dies, the indicator shows an error within 5 s;
  edits queue in memory and flush when the server returns. Closing the tab with unsaved edits shows the
  browser's leave-page prompt.
- **R-03 (Must) Local storage layout.** A data directory (default `./data/`, overridable by
  `HVM_DATA_DIR`, git-ignored) holds `app.db`, `plans/<uuid>.<ext>`, `models/<uuid>.<glb|gltf>` (stored
  as uploaded) and `thumbs/`. The schema is versioned and migrated on startup. A missing data dir is
  created on first run.
- **R-04 (Must) Local-only.** The server binds to `127.0.0.1`; there is no auth. The app makes **zero
  requests to non-localhost hosts**. Everything is bundled and served locally: pdf.js worker, cMaps and
  standard fonts; Draco and meshopt decoders (no library defaults that use a CDN); fonts; icons; no
  downloaded HDRI/environment presets. AC: an end-to-end test fails on any request to a non-localhost host.
- **R-05 (Must) Undo/redo**: Mod+Z / Mod+Shift+Z, ≥ 100 steps, session-only (cleared on reload).
  - **(a) Scope.** One history per project, covering the whole project document: calibration, walls and
    openings (including suggestion confirm/dismiss), detection Accept, layouts (create, duplicate, rename,
    **delete**), all placements, and project settings. **Outside history** (confirm dialogs instead):
    project deletion, file operations (plan upload, GLB import) and the global library. ModelAsset file
    garbage collection runs **only at startup**, so in-session undo never references a deleted file.
  - **(b)** Undoing or redoing a step that affects another layout first switches to that layout. A step that
    touches several layouts (e.g. recalibration) switches only if it doesn't touch the active one.
  - **(c)** View state is never in history: selection, tool, zoom, camera, step, view mode, active layout.
    It **is persisted** (debounced, like autosave) so that §5.1 can restore it.
  - **(d)** One gesture = one step (a drag, a rotation-handle turn, a typed field commit). Arrow nudges on
    the same selection within 1 s merge into one step. Esc during a gesture cancels it with no step.
  - **(e)** A gesture in progress is **transient shared state** that both views render. It is committed to
    the document, history and autosave only on release.
  - **(f)** The store, history and autosave infrastructure ships in **M1**, before the calibration UI.

### 3.2 Plan import

- **R-06 (Must) Raster import.** PNG, JPG and WebP via drag-and-drop or file picker, ≤ 100 MB. The
  original file is stored untouched. AC: an 8000 px image shows fit-to-view within 2 s.
- **R-07 (Must) Image size handling.**
  - Dimensions are read from the file header **before decoding**. Images over 150 MP are rejected.
  - Decoding and downscaling run off the main thread.
  - If the longest side is over 8000 px, the working raster is downscaled to 8000 px (original kept) and a
    notice is shown.
  - Under 800 px: warning "Low resolution; detection may be unreliable".
  - EXIF orientation is applied.
- **R-08 (Must) PDF import.** pdf.js rasterizes page 1 client-side at min(300 DPI, longest side 6000 px)
  on a white background. Both the PDF and the PNG are stored; the PNG is the working raster. Multi-page
  PDFs show "Using page 1 of N". *(Could: page picker with thumbnails.)*
- **R-09 (Could) Blank project.** "Start without a plan" gives a grid canvas with no calibration needed.
- **R-10 (Could) Rotate plan 90°** steps, only before calibration.

### 3.3 Calibration

- **R-11 (Must) Calibrate by line.** Tool C: click point 1, click point 2 (rubber band with live px length;
  Shift constrains to 0/45/90°; *Should:* 4× magnifier loupe), then enter the real length (cm or `m`).
  AC: on a plan with a known 500 cm wall spanning 600 px, after calibration the **basic measure tool**
  (R-52, unsnapped, shipped in M1) reads 500 ± 1 cm.
- **R-12 (Must) Sanity checks.** A line < 50 px warns "Short reference line — accuracy will suffer". A
  resulting plan extent < 200 cm or > 10 000 cm warns "Unusual scale, check the value" (Recalibrate / Keep).
- **R-13 (Must) Recalibration**, `k = s_new / s_old`, applied as one rule in one undo step:
  - **Plan-setup geometry is anchored to the image and scales by k**: wall endpoints, wall thickness,
    opening offsets and widths, and the project's default wall thickness.
  - **Furniture positions are anchored to the image and scale by k** about the origin, **in every layout**.
  - **Heights, elevations and furniture W×D×H are real-world sizes and never scale** (this includes
    opening heights and sills).
  - After scaling, thickness is clamped to [2, 100] cm and openings are re-fitted per R-25. A result toast
    lists any clamped or deleted objects. Warnings are recomputed.
  - The confirm dialog shows the change as a percentage ("Everything traced from the plan grows by 7.3 %").
    If |k − 1| > 10 % it recommends reviewing the walls, and deleting and re-detecting them if they were
    auto-detected.
  - The rescale is a pure function delivered with unit tests in M1. Its UI covers walls from M2 and items
    from M5.
- **R-14 (Must) Gating before calibration.** On image projects, before the first calibration only
  **Calibrate, Pan/zoom and the plan display** are available. Walls, openings, measure, detection, the
  Furnish step and exports are disabled with the tooltip "Set the scale first", and a banner with a
  Calibrate button is shown. Persisted geometry is therefore always in cm. Furnish gating arrives with the
  step tabs in M2.

### 3.4 Wall auto-detection (algorithm in §4)

- **R-15 (Must) Run detection** in a Web Worker with progress and Cancel. The worker loads and decodes the
  working raster itself (no main-thread pixel read). The UI stays interactive (no main-thread task > 50 ms).
  Requires calibration.
- **R-16 (Must) Detection dialog.**
  - Default path: **region** (drag a box; default whole raster) → *optional* **Pick wall colour**
    (eyedropper, one or more samples) → **Run**.
  - **Advanced** (collapsed): sensitivity (−2..+2; the tolerance when colour samples are used), min/max
    wall thickness (default 5 / 50 cm), wall style (Auto / Filled, plus Outlined once R-68 ships; until
    then Auto = Filled).
  - "Show what the detector sees" overlays the binary wall mask.
- **R-17 (Must) Review before commit.** Results form a proposal layer: walls blue, confidence < 0.5 orange
  dashed, dangling endpoints red dots, suggested openings (R-21) dashed. Actions: **Accept** (one undo step;
  walls get `source=auto`), **Re-run** (replaces the *proposal*), **Discard**. After Accept, a "Review N
  low-confidence walls" chip steps through them with Next/Prev.
- **R-18 (Must) Accuracy on synthetic clean plans.** Applies to the generator's **clean filled and clean
  finely hatched** variants only (stroke spacing ≤ 3 cm, §4.6), including those with shaded areas touching
  walls. Ground truth is continuous centre-lines through openings; openings are
  scored separately. Thresholds:
  - ≥ 90 % of ground-truth wall length recovered (centre-line within max(5 cm, thickness/2));
  - ≤ 10 % false-positive length;
  - thickness within ±30 % or ±3 cm;
  - ≥ 85 % of L/T corners joined;
  - ≤ 5 s at 4000 px on an Apple M1-class laptop.
- **R-19 (Must) Behaviour on noisy plans.** On the noisy synthetic set, detection completes within 10 s,
  never throws to the UI, and reports Good / Partial / Failed (§4.5). Failed shows the mask preview,
  concrete suggestions (shrink the region, pick the wall colour, raise sensitivity) and a **Draw walls
  manually** button. When walls touching shaded areas of the same tone are missing (removed with the
  over-thick regions, §4.2), the suggestion is "Pick the wall colour". Target, not a gate: ≥ 60 % recall when the outcome isn't Failed.
- **R-20 (Must) Re-running after Accept is additive.** A region run proposes only segments that existing
  walls don't already cover. A proposed segment is dropped if its centre-line lies within max(T/2, 5 cm) of
  an existing wall over ≥ 50 % of its length. New endpoints within the join tolerance of existing walls are
  joined to them (§2.1a). **Nothing existing is ever modified or deleted by detection.** To redo a bad area,
  the user multi-selects and deletes it first (R-23), then re-runs.
- **R-21 (Must) Opening suggestions.** Collinear wall gaps of 50–250 cm are bridged into one wall, and each
  gap becomes an opening with `status=suggested`. Suggested openings are dashed in 2D, aren't holes in 3D and
  aren't exported. The user confirms one by choosing its type in the inspector, or dismisses it with Delete;
  both are undoable. The default type is **door**. *(Should: guess the type from image evidence, i.e. ≥ 2
  thin parallel lines spanning the gap → window.)*
- **R-67 (Must) Real-plan acceptance.** Real plans live in `samples/plans/` (git-ignored; the user provides
  them) as `<name>.<png|jpg|webp|pdf>` + `<name>.json` ground truth (§4.6).
  - **If any real plans are present**, they gate M3 integration: with default parameters and the region
    stored in the JSON, every plan's outcome is not Failed. Plans tagged `clean` reach recall ≥ 80 % and
    false-positive length ≤ 15 %.
  - **If none are present**, the benchmark reports "real-plan gate: SOFT (no samples)" and does not block.
  - The thresholds are initial minimums: tune them, but keep gating on them.
- **R-68 (Should) Outlined and coarsely hatched walls** (walls drawn as double lines, with or without hatch
  strokes inside; §4.2). Built only after filled and finely hatched plans pass R-18/R-67. It becomes
  **Must** if any `samples/plans/` ground truth is tagged `outlined` or `hatched-coarse`. Targets on
  synthetic outlined and coarsely hatched plans are reported, not gated. Real plans of these kinds are still
  gated through R-67.

### 3.5 Wall & opening editing (step "1 Plan setup")

- **R-22 (Must) Draw walls.** Tool W: click to start; each click adds a vertex (chained segments);
  Enter/double-click finishes; Esc cancels the current segment.
  - Angle snaps to 0/45/90° relative to the project's `dominantAngleDeg` (default 0; set by detection)
    within ±5°. Alt disables snapping.
  - Endpoints snap (10 screen px) to existing endpoints (creating a join) and centre-lines (a
    T-attachment).
  - *Should:* while a chain is active, typing digits + Enter sets the exact segment length. Digits are
    captured by the tool, not by the view shortcuts.
  - New walls use the project's `defaultWallThicknessCm` (default 12; the **first** detection Accept sets
    it to the detected median) and `defaultWallHeightCm` (260). Changing the default height affects **new walls
    only**; an "Apply to all walls" action is undoable.
- **R-23 (Must) Edit walls.** Select (click), move the body, drag endpoint handles, following the §2.1d
  semantics. Inspector: length (typed per §2.1d), thickness (2–100 cm), height (50–500 cm). Delete removes
  a wall and its openings. **Multi-select of walls and openings** (Shift+click, marquee) + Delete.
  *Should:* split a wall at a point (context menu).
- **R-24 (Must) Doors & windows.** Tool D (door 80 wide × 205 high) and N (window 120 × 120, sill 90).
  - Hovering a wall previews the opening centred under the cursor; click places it.
  - Openings stay within the wall's **clear span** (§2.1b) and keep ≥ 5 cm between each other.
  - Drag moves an opening along the wall; end handles resize it.
  - Doors: X flips swing side, Shift+X flips hinge side (§2.1c).
  - *Should:* type "passage" (an opening with no leaf).
- **R-25 (Must) Opening integrity.** If an edit leaves an opening outside the clear span, it shrinks to fit.
  If it would be < 30 cm wide, it is deleted with an undoable toast.
- **R-26 (Must) 2D structure rendering** from the shared solids (§2.1b): walls as filled dark polygons
  with no gaps or overlaps at joins; doors as gap + leaf line + swing arc; windows as gap + double line. The
  plan image sits beneath with per-step opacity (defaults: 100 % in Plan setup, 50 % in Furnish) and a hide
  toggle.

### 3.6 Editor basics

- **R-27 (Must) Two-step workspace.** Step tabs "1 Plan setup" / "2 Furnish". In Plan setup, items are
  dimmed and not selectable; in Furnish, walls and openings aren't selectable. Furnish works without walls
  (banner: "No walls yet — wall warnings disabled").
- **R-28 (Must) Pan/zoom** (Figma convention):
  - trackpad pinch (ctrl+wheel) zooms around the cursor;
  - two-finger scroll pans;
  - a mouse wheel zooms;
  - Space+drag, middle-drag or the H tool pans;
  - F fits the view.

  Zoom range is 5 %–2000 %; 100 % = 1 working-raster px per CSS px. The status bar shows the cursor in cm.
- **R-29 (Must) Numeric precision.** Every geometric property of the selection is editable in the
  inspector. Invalid input gets a red outline and is not committed; Esc reverts.

### 3.7 Items & library

- **R-30 (Must) Built-in catalog** of parametric types: procedural shapes (composed boxes/cylinders) in 3D
  and a top-view glyph in 2D. Defaults (W×D×H cm):
  - double bed 160×200×100, single bed 90×200×100 (H = total height including the headboard), sofa 200×90×85, armchair 80×85×85;
  - wardrobe 100×60×200, chest of drawers 80×45×90, bookshelf 80×30×180, TV stand 160×40×50;
  - dining table 160×90×75, chair 45×50×90, desk 120×60×75;
  - fridge 60×65×185, kitchen cabinet 60×60×90, washing machine 60×60×85;
  - bathtub 170×75×55, toilet 38×70×80, wash basin 60×45×85;
  - rug 200×140×1 (non-colliding), plant 40×40×120.

  Geometry is derived **only from W×D×H and colour** (no hidden per-type parameters). Part sizes are
  proportional, with absolute clamps; a bed's mattress top, for example, is at 50 % of H (50 cm by
  default), and the headboard rises to full H at the back. **AC (property test):** for every type at minimum (10×10×1), default and maximum sizes,
  every part has a positive size and lies within the W×D×H box.
- **R-31 (Must) Custom box item**: name, W×D×H, colour.
- **R-32 (Must) Item properties**: name; W and D (10–2000 cm); H (1–500 cm); colour (picker + 12 presets);
  elevation (0–300 cm); `collides` (default true; rug false); notes. Footprints are rectangles. Every 2D
  footprint shows a **front tick** at the middle of its front edge. `collides = false` excludes the item from
  **all** warnings.
- **R-33 (Must) Add items.** Drag from the Items panel onto the 2D (or 3D) canvas, or click "Add" (places
  at the viewport centre). Mod+D duplicates with a 20 cm offset; Delete removes; arrows nudge 1 cm
  (Shift: 10 cm).
- **R-34 (Must) Reusable library across projects.** "Save to library" works from any placement. The
  Library tab offers search, thumbnails, edit and delete. **Placements are snapshots**: adding from the
  library copies the spec, so library edits never change existing placements (`libraryItemId` is kept as
  provenance only).
- **R-35 (Must) GLB/glTF import.**
  - **Accepted files**: `.glb` and self-contained `.gltf` (embedded buffers and images), ≤ 50 MB,
    stored as uploaded.
  - **Import pipeline**, used identically by the preview and the placement renderer:
    1. Load the default scene; drop cameras and lights.
    2. Apply the **orientation**: one of the 24 axis-aligned rotations, stored as a quaternion and
       built from button presses, each a 90° rotation about a world axis applied after the previous
       ones. The default is **identity** (glTF +Z front = item front, +Y up).
    3. Compute the precise bounding box of the **oriented** model from vertices (skinned meshes in bind
       pose).
    4. Recentre so the footprint centre is at the origin and min y = 0.
    5. Scale per axis: **X → W, Y → H, Z → D**.
  - **Dialog**: 3D preview, oriented bbox (m), triangle count, and W×D×H inputs, prefilled from the
    oriented bbox × 100 and re-prefilled when the orientation changes. **Lock proportions** is on by
    default and uses the oriented bbox ratios.
  - **Result**: import creates a **ModelAsset + LibraryItem (kind=model)**, with an optional "Place now".
  - Model placements also default to lock proportions in the inspector.
- **R-36 (Must) Orientation fix.** The preview shows a floor grid and a "FRONT" arrow; buttons rotate the
  model 90° about X / Y / Z (world axes). **The orientation is immutable once the dialog closes**; to
  change it, re-import the file.
- **R-37 (Must) GLB failure handling**: see §7.
- **R-38 (Should) Compressed GLB**: Draco and meshopt (`EXT_meshopt_compression`) with locally bundled
  decoders. KTX2/Basis are rejected with a clear message.
- **R-39 (Should) Multi-select items**: Shift+click and marquee in Furnish. Selected items move together;
  R rotates the group 90° about its bounding-box centre.
- **R-40 (Should) Lock item** (L): locked items can't be moved or rotated; a lock icon shows in 2D.
- **R-41 (Should) Layout item list**: placements with warning icons; a click selects and pans to the item.

### 3.8 Arranging: snapping, rotation, collisions, measurements

- **R-42 (Must) Wall snapping.**
  - Tolerance = 10 screen px converted to cm, clamped to [2, 30] cm. Snapping uses the face segments from
    §2.1b.
  - While dragging, an item edge within tolerance of a wall face and within 10° of parallel snaps the
    rotation to exactly parallel and the edge flush (0 cm gap).
  - Two walls (a corner) snap both axes.
  - Items penetrating a wall by ≤ tolerance are pulled out flush.
  - The snapped edge is highlighted; **Alt** disables all snapping.
- **R-43 (Should) Item-to-item snapping**: flush abutment of parallel edges, with the same tolerance.
  Priority: wall > item > grid. *(Could: alignment guides.)*
- **R-44 (Should) Grid snapping** toggle (G), 5 cm, off by default.
- **R-45 (Must) Rotation.** R = +90° (clockwise), Shift+R = −90°, about the footprint centre. The rotation
  handle snaps to 90° steps; with **Shift** held it rotates freely (1° resolution, soft-snapping to 90°
  multiples within ±2°). The inspector accepts any angle (0.1°). Rotation never auto-resolves collisions.
- **R-46 (Must) Item–item collision.** Both items have `collides=true`, their rotated footprints overlap
  with penetration depth **> 0.5 cm** (flush contact is not a collision), **and** their vertical ranges
  `[elevation, elevation+H]` overlap by > 0.5 cm.
- **R-47 (Must) Wall collision.** The item footprint overlaps a wall solid (§2.1b, openings cut out) by
  > 0.5 cm in plan and vertically. A window frees only the region above its sill.
- **R-48 (Should) Door-swing clearance.** A confirmed door's swing quarter-disc (§2.1c), overlapped by a
  colliding item with elevation < 200 cm, gives the warning "Blocks door".
- **R-49 (Could) Outside-walls warning**, if an interior polygon is implemented.
- **R-50 (Must) Warning presentation.** Warnings never block placement. The item gets a red outline (2D)
  or red tint (3D) and an icon; the status bar shows the count; the Warnings panel lists each warning, and a
  click selects. During a drag, only the dragged item(s) are re-checked, within a **≤ 4 ms** budget at 200
  items. A full pass runs on release.
- **R-51 (Must) Drag feedback.** While any drag or rotation is in progress (started in 2D **or 3D**, since
  gesture state is shared, R-54), the **2D view** shows a W×D label plus up to 4 distance
  lines from each side's midpoint outward along the item's local axes to the nearest wall face (if ≤ 500 cm),
  in whole cm. *(Should: also for a single idle selection.)*
- **R-52 (Must) Measure tool** (M), 2D only. Click A, click B → length in cm (1 decimal) and m; Shift
  constrains to 0/45/90°; Esc clears; the next click starts a new measurement. **M1** ships it unsnapped.
  **M6** adds snapping (8 screen px) to wall corners and faces and to item corners and edges.
  *(Could: pin measurements into PNG export.)*

### 3.9 3D view

- **R-53 (Must) 3D scene.** Floor with the plan texture (≤ min(4096 px, GPU max); toggle to a solid colour);
  walls extruded from the shared solids, with **holes** for confirmed openings (§2.1e); items; no ceiling;
  hemisphere + directional light. *(Should: shadows toggle, default on.)*
- **R-54 (Must) View modes**: 2D / Split (draggable divider, default 50/50) / 3D, keys 1/2/3. **Live sync**:
  both views render from the **same store update**, including in-progress gesture state (R-05e). Selection
  is shared.
- **R-55 (Must) Orbit camera**: rotate (left-drag on empty space), pan (right-drag or Shift+drag), zoom
  (wheel), min distance 0.5 m, kept above the floor. Presets: Top / Isometric / Fit.
- **R-56 (Must) Item interaction in 3D** (Furnish only). **Picking selects items only**; walls and openings
  are edited in 2D only. Dragging moves items on the plane at their elevation with the same snapping and
  warnings as 2D. R rotates; Delete removes. *(Should: distance labels in 3D.)*
- **R-57 (Should) Walk mode** (P): pointer-lock first person, eye height 165 cm, WASD at 1.4 m/s (Shift ×2).
  Walls and windows block movement (0.25 m radius); doors and passages don't. While active, walk mode captures every key except
  Esc. Esc returns to the previous orbit camera. If pointer lock is denied, falls back to drag-to-look.
- **R-58 (Should) Cutaway walls** toggle: walls rendered at 100 cm height. *(Could: fade walls facing the
  camera.)*

### 3.10 Layouts & comparison

- **R-59 (Must) Layout CRUD.** A project always has ≥ 1 layout ("Layout 1" from R-01). The header switcher
  can create (empty), duplicate (copies placements, **keeping their `lineageId`**), rename, and delete (not
  the last one; undoable, so no confirm dialog). Walls, openings and calibration are shared by all layouts.
- **R-60 (Must) Compare mode.** Pick layouts A and B → two 2D panes with synced pan/zoom. Placements match
  by **equal `lineageId`** (each placement gets a new `lineageId` when it is added or duplicated with
  Mod+D; duplicating a whole layout copies them). Colours: only-in-A red, only-in-B green,
  moved/rotated/resized (> 1 cm or > 0.5°) amber with a ghost. Summary: item count and warning count per
  layout.
- **R-61 (Could) Free floor area** in the compare summary and status bar (needs an interior polygon).
- **R-62 Removed** (3D compare).

### 3.11 Export

- **R-63 (Must) Export 2D PNG** of the current layout.
  - Options: plan image on/off, labels on/off, numbered legend on/off, and 1/2/4 px per cm (capped at
    8000 px longest side, with the effective value shown).
  - Always includes the title (project — layout) and a 1 m scale bar.
  - Bounds: walls ∪ items + 50 cm margin (the whole plan if there are no walls).
  - Ships in **M6**.
- **R-64 (Must) Export 3D PNG** of the current camera at 1×/2×/4× (capped to the GPU max, shown if capped),
  without selection or gizmos. Ships in **M4**.
- **R-65 (Must) Export CSV** of the current layout. Columns: `layout, #, name, type,
  source(catalog|box|model), width_cm, depth_cm, height_cm, elevation_cm, x_cm, y_cm, rotation_deg, color,
  warnings, notes`. UTF-8 with BOM, RFC 4180 quoting. `#` matches the PNG legend. *(Should: all layouts.)*
  Ships in **M6**.
- **R-66 (Must) File names**: `<project>-<layout>-2d|3d|items-YYYYMMDD.<png|csv>`, slugified, delivered as
  browser downloads. The rule ships with the first export that uses it: 3D in **M4**, 2D and CSV in **M6**.

---

## 4. Wall auto-detection approach

**Scope.** v1 targets raster plans whose walls are **filled bands (solid, grey, coloured or finely
hatched)**. Outlined (double-line) and coarsely hatched walls are R-68 (Should). Photos with perspective, hand sketches and vector-PDF
parsing are out of scope. Manual drawing (R-22) is the always-available fallback, and the review flow
assumes the user fixes 5–20 % of the result. Detection runs after calibration, so every threshold is
physical (cm), which is the main robustness lever.

### 4.1 Pre-processing

1. **Working resolution**: resample the ROI to 1 px ≈ 1.5 cm (never upscale; cap 4000 px). Keep the
   transform back to working-raster px.
2. **Colour path** (if wall colour was sampled): foreground = pixels within a colour distance (CIE ΔE,
   tolerance set by sensitivity) of any sample. Skip step 3.
3. **Grayscale path**: luma, alpha flattened onto white. Otsu threshold plus a bimodality measure:
   - strongly bimodal → global Otsu;
   - otherwise → Sauvola adaptive threshold with window **≥ 2.5 × max thickness** (≥ 125 cm by default),
     k = 0.2.

   Sensitivity shifts the threshold by ±5–10 %.
4. **Fine-hatch consolidation**: morphological **closing** with a disk of diameter ≈ 2 working px
   (≈ 3 cm), so **finely** hatched walls (stroke spacing ≤ ≈ 3 cm) become solid before thin-stroke removal.
   The closing is deliberately **not** enlarged: at 10–15 cm it would fuse text, dimension lines and
   furniture symbols into wall-thick blobs. Coarse hatching is handled as outlined walls (R-68).
5. **Despeckle**: drop components smaller than (3 cm)², and components whose bbox is < 2 × min thickness on
   both axes (text glyphs, ticks).

### 4.2 Wall mask

- **Filled (default; Auto = Filled until R-68)**:
  1. **Opening** with a disk of diameter = min thickness removes thinner strokes (text, dimension lines,
     furniture outlines, door arcs).
  2. **Remove over-thick regions** with a **white top-hat**:
     `mask := mask − opening(mask, disk ⌀ 1.5 × max thickness)`. That is: erode by radius
     0.75 × max, dilate back by the same radius, and subtract the result from the mask. This removes shaded
     balconies, tiled areas, neighbouring units and filled counters while keeping walls that touch them.
     Whole connected components are never removed, and the eroded core alone is never removed. Known
     limitation: a wall bordering a shaded area **of the same tone** is eaten too, and the fix is the colour
     eyedropper (R-19 suggestion).
  3. Estimate the typical thickness `T` as the mode of 2 × DT (distance transform) along the mask skeleton.
- **Outlined / coarsely hatched (R-68)**: pair long thin parallel lines 5–50 cm apart, each ≥ 100 cm long,
  and fill the band between them, ignoring any strokes inside a paired band. Then continue as Filled. Auto tries Filled first and falls back to Outlined if Filled
  explains < 0.5 % of the ROI.

### 4.3 Segment extraction

1. **Dominant orientation** θ₀ from a gradient-orientation histogram (mod 90°); stored as the project's
   `dominantAngleDeg` on the **first** Accept.
2. **Skeletonize** (Zhang–Suen) and prune spurs < 1.5 T.
3. **Trace** polylines between junction/end pixels; simplify with Ramer–Douglas–Peucker (ε = 0.4 T).
4. **Angle regularization**: segments within ±3° of θ₀ + k·90° snap to that angle (re-fitted). Others are
   kept. Curves become short polylines.
5. **Thickness** = 2 × median DT along the segment. Segments whose median exceeds max thickness are
   **dropped** (not clamped). Thickness variation (CV > 0.35) lowers confidence.
6. **Extend free ends** by T/2 along their direction, clipped to the mask (skeletons stop about T/2 short).
7. **Merge**: collinear segments (Δangle < 3°, offset < 0.5 T, gap < 1.5 T, similar thickness) fuse.
   **Bridge openings** (R-21): collinear pairs with a 50–250 cm gap fuse into one wall, and the gap becomes
   a suggested opening (default type door; image-evidence guess per R-21 Should).
8. **Join corners**: endpoints within max(T, 15 cm) of another endpoint or centre-line are extended or
   trimmed to the centre-line intersection, then written as exact joins or T-attachments (§2.1a).
9. **Prune** segments < 30 cm that aren't joined at both ends.

### 4.4 Output

Walls `{a, b (cm), thickness, confidence}`, suggested openings `{wall, offset, width, guessedType}` and
diagnostics (mask, outcome, coverage, timings), converted from working-resolution px to world cm.
**Confidence** = mask support (foreground fraction of the wall's rectangle) × thickness consistency ×
length factor (penalizing < 3 T). Confidence < 0.5 is flagged.

### 4.5 Outcome and failure handling

- **Coverage** = share of wall-mask pixels inside some output wall rectangle.
- **Density** = total wall length / area of the **bounding box of the output walls** (not the ROI, so
  margins, legends and title blocks don't count).
- **Good**: coverage ≥ 70 % **and** the wall graph has ≥ 1 cycle whose polygon (shoelace) encloses
  ≥ 10 m² **and** density is within 0.2–3 m/m².
- **Partial**: coverage 40–70 %, or no such cycle. Message: "outline not closed — check the red
  endpoints".
- **Failed**: coverage < 40 %, no segments, or density outside the range. No proposal by default ("Show
  anyway" is available); the mask preview, suggestions and the manual-drawing CTA are shown.
- A worker exception or the 30 s hard timeout counts as Failed ("Detection crashed on this image"), and the
  worker restarts. Nothing touches the project before Accept.

### 4.6 Validation fixtures and benchmark

- **Synthetic generator** (M3, starts right after M0): random apartment wall graphs with ground-truth JSON.
  - Variants:
    - clean filled;
    - clean finely hatched (stroke spacing ≤ 3 cm);
    - light/coloured fills (partitions lighter than load-bearing walls);
    - **shaded or tiled floor areas touching walls** (balconies, bathrooms) in a different tone from the
      walls;
    - outlined, and coarsely hatched (spacing up to 0.6 × thickness).

    Each variant includes text, dimension lines, door arcs, window line-triples, furniture glyphs, a
    legend/title block and wide margins.
  - Noisy versions: rotated 0–3°, Gaussian noise, blur, JPEG q=60.
  - At least 20 clean filled + finely hatched (≥ 5 of them with touching shaded areas), 10 noisy, and 5
    each of outlined and coarsely hatched.
- **Real plans**: `samples/plans/` (git-ignored, user-supplied). Ground truth `<name>.json` holds:
  - calibration (two working-raster points + cm);
  - the ROI (for hand-traced projects: the bbox of the walls + 50 cm) and optional wall-colour samples;
  - tags (`clean|noisy`, `filled|hatched-fine|hatched-coarse|outlined`);
  - walls as **continuous centre-lines through openings** with thickness;
  - openings `{wall index, offset, width, type}`.

  Ground truth is created with a **dev-only script** that dumps a project drawn by hand in the app to
  fixture JSON (not a user-facing export). The script also saves the **working-raster PNG** next to it as
  `<name>.raster.png`, so the benchmark never has to rasterize a PDF outside the browser. The script needs M2, so real-plan gating happens at **M3
  integration**.
- **Benchmark command**: prints per-fixture recall, precision, thickness error, corner-join rate, opening
  recall and time. It asserts R-18 on synthetic clean filled/finely hatched and R-67 on the real plans
  (hard if present, soft report if none). Synthetic outlined, coarsely hatched and noisy numbers are
  reported only.

### 4.7 Interaction with manual fixing

Proposal → Accept → ordinary walls (`source=auto` is provenance only; edits don't change behaviour). The
fix-up loop for a bad area: marquee-select its walls → Delete → region re-run (additive, R-20), or draw them
by hand. The **first** Accept sets the project's default thickness (median T) and `dominantAngleDeg`;
later (region) Accepts leave them unchanged.

---

## 5. UX layout

### 5.1 Screens

1. **Home**: project grid (thumbnail, name, modified date, ⋯ menu: rename/delete) and a "New project" card.
   Empty state: "Create your first project" + a drop zone that creates a project from a dropped plan (name =
   file name).
2. **Workspace**: the editor. Opening a project restores the last step, view mode, layout and both
   cameras (stored as view state, outside history).
3. **Library manager**: a modal opened from the Items panel. It filters by kind and allows edit/delete
   (warning: "used by N placements — they keep their copy").
4. **Compare**: a workspace mode that replaces the canvas with two 2D panes and a summary strip.

### 5.2 Workspace layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← Projects │ Flat on Długa ▾ │ [1 Plan setup | 2 Furnish] │ Layout: Sofa by window ▾ │
│                                   │ [2D|Split|3D] │ Compare │ Export ▾ │ Saved ✓ │
├────┬────────────┬─────────────────────────────────────────────┬──────────────┤
│Tool│ Items      │                                             │  Inspector   │
│bar │ (Furnish)  │      2D canvas        ┃       3D view       │ (selection)  │
│ V  │ Catalog |  │                       ┃                     │──────────────│
│ H  │ Library |  │                       ┃                     │  Warnings(2) │
│ C  │ In layout  │                       ┃                     │              │
│ W  │ search…    │                       ┃                     │              │
│ D  │ + Box      │                       ┃                     │              │
│ N  │ ⇪ GLB      │                       ┃                     │              │
│ M  │            │                       ┃                     │              │
├────┴────────────┴─────────────────────────────────────────────┴──────────────┤
│ x 312 cm  y 148 cm │ 1 px = 0.84 cm │ 85 % │ Snap ✓ Grid ✗ │ ⚠ 2              │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Toolbar**:
  - Plan setup: Select, Pan, Calibrate, Wall, Door, Window, Measure, plus the **Detect walls** button.
  - Furnish: Select, Pan, Measure.
  - Disabled tools explain why in a tooltip (R-14). The active tool's hint shows at the bottom of the
    canvas ("Click the first point of a known length").
- **Items panel** (Furnish only, collapsible left drawer): Catalog grid (icon, name, default size),
  Library, In-layout list (R-41), "+ Box", "Upload GLB".
- **Inspector**: properties of the selection. With no selection, it shows project/layout settings:
  default wall height and thickness, plan opacity, floor colour, shadows, cutaway walls.
- **Warnings panel**: below the inspector, collapsible.

### 5.3 Keyboard shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| V | Select | Mod+Z / Mod+Shift+Z | Undo / Redo |
| H, Space-hold | Pan | Delete / Backspace | Delete selection |
| C | Calibrate | Mod+D | Duplicate |
| W | Draw wall | R / Shift+R | Rotate +90° / −90° |
| D | Door | Arrows / Shift+Arrows | Nudge 1 / 10 cm |
| N | Window | Alt (hold) | Disable snapping |
| M | Measure | Shift (while rotating) | Free rotation |
| X / Shift+X | Flip door swing / hinge | G | Grid snap toggle |
| 1 / 2 / 3 | 2D / Split / 3D | F | Fit to view |
| P | Walk mode (3D) | L | Lock/unlock item |
| Esc | Cancel gesture → deselect → Select tool | ? | Shortcut overlay |

**Modal key capture**:
- Shortcuts are ignored while a text input has focus.
- While a wall chain is active, digits, Backspace and Enter go to the length entry.
- Walk mode captures every key except Esc.

### 5.4 Empty and guidance states

- **No plan**: the canvas is a drop zone, "Drop a floor plan (PNG, JPG, WebP, PDF)", with Browse….
- **Not calibrated**: yellow banner, "Set the scale: click Calibrate and measure a known length". Other
  tools are disabled (R-14).
- **Calibrated, no walls**: banner, "Detect walls automatically or draw them (W)", with a **Detect walls**
  button.
- **Furnish with an empty layout**: hint "Drag items from the left panel onto the plan".
- **Empty library**: "Items you save from a layout appear here."
- **Step tabs** show check marks as setup completes (plan ✓ scale ✓ walls ✓).

### 5.5 Error states

- **Transient errors** (autosave retry, capped export): toast, 6 s, with an action where relevant.
- **Backend unreachable on load**: full-page "Can't reach the local server. Start it with `pnpm dev` and
  press Retry."
- **Import errors**: inline in the import dialog with the reason and the next step; nothing is persisted.
- **Missing files**: placeholders (§7).

---

## 6. Domain data (conceptual)

| Entity | Key fields |
|---|---|
| **Project** | id, name, createdAt, updatedAt, defaultWallHeightCm (260), defaultWallThicknessCm (12), dominantAngleDeg (0), floorColor, planOpacitySetup (1.0), planOpacityFurnish (0.5), shadows, cutaway, thumbnailPath, viewState (step, viewMode, activeLayoutId, camera2D, camera3D; not in history) |
| **PlanFile** | id, projectId, originalName, originalPath, mime, sizeBytes, sha256, workingRasterPath, widthPx, heightPx (working raster), originalWidthPx, originalHeightPx, pdfPageCount? |
| **Calibration** | projectId, p1, p2 (working-raster px), lengthCm, cmPerPx (derived), updatedAt |
| **Wall** | id, projectId, ax, ay, bx, by (cm), thicknessCm, heightCm, source (auto/manual; provenance), confidence?, detectionRunId? |
| **Opening** | id, wallId, type (door/window/passage), status (suggested/confirmed), offsetCm, widthCm, heightCm, sillCm, hinge (start/end), swing (left/right per §2.1c) |
| **DetectionRun** | id, projectId, params (ROI, colour samples, sensitivity, thickness bounds, style), outcome, coverage, durationMs, createdAt (diagnostics) |
| **Layout** | id, projectId, name, sortOrder, createdAt, updatedAt |
| **LibraryItem** (global) | id, name, kind (catalog/box/model), catalogType?, widthCm, depthCm, heightCm, elevationCm, color, collides, modelAssetId?, thumbnailPath, createdAt |
| **ModelAsset** (global) | id, originalName, path, format (glb/gltf), sizeBytes, sha256, orientation (quaternion, one of 24), orientedBBoxM, triangleCount, thumbnailPath |
| **Placement** | id, layoutId, lineageId, libraryItemId?, name, kind, catalogType?, modelAssetId?, widthCm, depthCm, heightCm, elevationCm, color, collides, lockProportions, xCm, yCm, rotationDeg, locked, notes, sortIndex |
| **AppSettings** | snapping, grid, splitRatio, lastProjectId |

Rules:
- Deleting a wall deletes its openings.
- Deleting a layout deletes its placements.
- Deleting a project deletes its plan files, walls, layouts and placements. The library and model assets
  are global and survive.
- Model files are removed only at **startup** when no LibraryItem or Placement references them.
- Warnings, wall solids and clear lengths are **derived, never persisted**.

---

## 7. Unhappy paths

Each row has a priority and the milestone that owns it; there is no catch-all sweep at the end.

| Situation | Behaviour | Pri / M |
|---|---|---|
| Unsupported type / extension mismatch | Rejected by magic-byte sniffing; supported formats listed. | Must / M1 |
| Corrupt image | "This image couldn't be read." Nothing stored. | Must / M1 |
| > 100 MB or > 150 MP (from header) | Rejected with the size shown; > 8000 px downscaled (R-07). | Must / M1 |
| Multi-page PDF | Page 1 + "Using page 1 of N". | Must / M1 |
| Encrypted PDF / zero pages | "Password-protected PDFs aren't supported — export the page as an image." | Must / M1 |
| Uncalibrated plan | Gating per R-14. | Must / M1 |
| Recalibration with content | R-13 rules, clamping and toast. | Must / M2, M5 |
| Detection finds nothing / garbage | Failed outcome (§4.5). | Must / M3 |
| Detection crash / > 30 s | Failed; worker restarted. | Must / M3 |
| Re-run over existing walls | Additive; duplicates suppressed (R-20). | Must / M3 |
| Opening no longer fits its wall | Shrink or delete per R-25. | Must / M2 |
| Item dims invalid | Rejected input (R-29). | Must / M5 |
| Corrupt GLB / parse error | "Couldn't read this 3D file (details…)". Nothing stored. | Must / M7 |
| glTF with external .bin/textures | "This .gltf references external files. Export as .glb instead." | Must / M7 |
| GLB native size implausible (> 20 m or < 1 cm) | Warning "Native size looks like mm or cm". Prefill keeps the ratios with the longest side = 100 cm. The final size is the entered W×D×H. | Must / M7 |
| GLB wrong orientation | Fixed manually in the preview (R-36); no auto-guess. | Must / M7 |
| GLB > 50 MB / > 2 M triangles | Rejected. 200 k–2 M triangles: warning "may slow down 3D view". | Must / M7 |
| GLB uses KTX2 / unsupported required extension | Rejected, naming the extension. | Must / M7 |
| GLB file missing at load | Hatched W×D×H box with "Model file missing"; still movable and exported. | Must / M7 |
| Plan image missing at load | Hatched placeholder of the raster size; walls and items keep working. | Must / M1 |
| Re-link a missing file | File picker replaces the path after a dimension check. | Could / M10 |
| DB file missing | Created fresh with migrations; orphan files left untouched and logged. | Must / M0 |
| DB corrupt / migration fails | Server refuses to start, printing the DB path; never auto-deletes. | Must / M0 |
| Server down mid-session | Autosave retry (R-02). | Must / M1 |
| WebGL unavailable / context lost | 3D pane shows "3D view unavailable" + Retry; 2D keeps working. | Must / M4 |
| Pointer lock denied | Walk mode falls back to drag-to-look. | Should / M8 |
| Extreme zoom / coordinates | Zoom capped (R-28); world limited to ±100 000 cm. | Must / M1 |
| Two tabs on one project | Last write wins. *(Could: detect a newer `updatedAt` and offer Reload.)* | Could / M10 |

---

## 8. Non-functional requirements

- **N-01 Performance (Must)**:
  - **Scenario**: split view, 200 placements (including 20 distinct GLB models, ≤ 500 k triangles total),
    150 walls, shadows on, at 1440p.
  - **Test**: a scripted 5-second drag on the user's machine (an Apple M1-class laptop as reference) gives
    **p95 frame time ≤ 20 ms** in both views.
  - **Warning budget**: ≤ 4 ms per drag frame (R-50).
- **N-02 Load (Must)**: an 8000 px plan with 200 items is interactive < 2 s after navigation (warm server).
  Image decoding stays off the main thread.
- **N-03 Detection (Must)**: ≤ 5 s on clean plans and ≤ 10 s on noisy ones at 4000 px, in a worker
  (R-15).
- **N-04 Memory (Should)**: < 1.5 GB in the N-01 scenario.
- **N-05 Durability (Must)**:
  - SQLite in WAL mode;
  - each committed action is transactional;
  - files are written atomically (temp + rename) before any row references them.
- **N-06 Local-only and install (Must)**:
  - Requirements: no auth; 127.0.0.1 only; no telemetry and no CDN (R-04); works offline.
  - `pnpm install` on a clean clone builds better-sqlite3's native binary. pnpm 10 skips install scripts by
    default, so it must be allow-listed (e.g. `onlyBuiltDependencies`).
- **N-07 Browsers**:
  - The user's main desktop browser is the **Must** target, assumed to be **Chrome latest** until the user
    says otherwise. Safari and Firefox latest get smoke tests (**Should**).
  - Minimum window 1280×720. No mobile or touch.
- **N-08 Usability (Should)**: every tool has a visible hint, focus rings are visible, text contrast meets
  WCAG AA.
- **N-09 Testability (Must)**:
  - Pure modules have unit and property tests. These include wall solids (§2.1), snapping, collisions,
    recalibration rescale, procedural item builders, GLB normalisation maths and detection.
  - Each milestone has **automated exit gates**: named Playwright scenarios taken from §1.1, plus the
    detection benchmark (§4.6).

---

## 9. Out of scope (v1)

- **Building**: multiple floors and stairs; ceilings, roofs, lighting design; true arc walls; room
  detection, naming and per-room area.
- **Rendering**: photoreal rendering; material and texture editing; door leaves and window glass in 3D.
- **Plan input**: perspective correction of photographed plans; OCR or auto-calibration from dimension
  text; vector-PDF wall extraction; replacing a project's plan image.
- **Data**: product URL scraping; JSON project import/export (the fixture dump script is dev-only); cloud
  sync, accounts, sharing.
- **Platform**: imperial units, i18n; mobile/touch; AR/VR; print-to-scale PDF.
- **Items**: physics and stacking; non-rectangular footprints; item textures; animation.
- **Editing**: editing walls and openings in 3D; measuring in 3D; 3D compare; propagating library edits to
  placements; automatic GLB orientation guessing.

---

## 10. Milestones

Every milestone has a human **Demo** and an automated **Gate**.

**Dependencies**:
- **Critical path**: M0 → M1 → M2 → M5 → M6 → M8 → M10.
- **Can start right after M0**, driven by fixture documents:
  - the M3 detection core and generator;
  - M4 3D rendering;
  - the M5 procedural item builders.

  These integrate with the UI once M2 lands.
- **M7** follows M5 in parallel with M6. **M9** follows M5 and needs M6 only for warning counts.

- **M0 Foundation**: repo, `pnpm dev`, Fastify + SQLite + migrations, file store, domain types, §2
  conventions, the **§2.1 wall-solid function** with tests, project CRUD with a default layout, Home.
  - Demo: create, rename and delete projects; they survive a reload.
  - Gate: DB/file/solids unit tests; Playwright "project CRUD"; the no-external-request check.
  - Covers R-01, R-03, R-04.
- **M1 Plan import & calibration** [track A]: store, history and autosave infrastructure (R-05f, R-02),
  raster/PDF import, size handling, 2D canvas pan/zoom, calibration, **basic measure** (unsnapped), the
  recalibration rescale as a pure function.
  - Demo: drop a PDF, calibrate, measure a wall to ±1 cm.
  - Gate: Playwright "import+calibrate"; rescale unit tests.
  - Covers R-06–R-08, R-11, R-12, R-13 (logic), R-14 (tools), R-28, R-52 (basic).
- **M2 Structure editor** [A]: draw and edit walls and openings per §2.1, multi-select + delete, 2D
  structure rendering, undo UI, inspector, step tabs + Furnish gating, recalibration UI for walls.
  - Demo: trace an apartment by hand with doors and windows; undo and recalibrate.
  - Gate: Playwright "trace apartment"; join/edit semantic tests.
  - Covers R-22–R-27, R-29.
- **M3 Wall detection** [track B]: generator, fixtures, benchmark and worker pipeline (from M0), then the
  dialog, review, Accept and additive re-run (after M2), then real-plan gating.
  - Demo: detect a clean plan, accept, fix two walls.
  - Gate: benchmark passes R-18, and R-67 hard or soft.
  - Covers R-15–R-21, R-67, (R-68).
- **M4 3D view + 3D PNG** [track C]: shared solids extruded with holes, floor texture, orbit, split view,
  live sync, cutaway, 3D PNG export.
  - Demo: edit a wall in 2D and see it update in 3D; export a PNG.
  - Gate: Playwright "split sync"; screenshot test of the fixture scene.
  - Covers R-53–R-55, R-58, R-64, R-66 (3D file name).
- **M5 Items & library** [track D]: catalog builders (from M0), boxes, placements in 2D and 3D, inspector,
  duplicate/nudge/rotate keys, library, recalibration UI for items.
  - Demo: furnish a room; reuse a library item in another project.
  - Gate: R-30 property test; Playwright "furnish room".
  - Covers R-30–R-34, R-39–R-41, R-45.
- **M6 Arrangement + 2D exports** [A]: wall and item snapping, collisions, door swing, drag labels,
  measure snapping, 2D PNG and CSV export.
  - Demo: sofa flush to a wall, walkway measured, collision warning, exports open in Preview, Numbers and
    Excel.
  - Gate: snapping and collision unit tests; Playwright "arrange+export".
  - Covers R-42–R-48, R-50–R-52, R-63, R-65, R-66.
- **M7 GLB pipeline** [D]: import dialog and pipeline (R-35), orientation, Draco/meshopt, failure rows,
  missing-file placeholder.
  - Demo: import a Z-up GLB, fix it, place it in both views.
  - Gate: normalisation maths tests; Playwright over a GLB test set (Y-up, Z-up, mm-scaled, Draco, meshopt,
    multi-mesh, skinned, corrupt, external refs).
  - Covers R-35–R-38.
- **M8 3D interaction** [C]: pick, drag and rotate items in 3D with snapping and warnings; walk mode.
  - Demo: rearrange using 3D only; walk through a door.
  - Gate: Playwright "3D drag"; N-01 scripted drag.
  - Covers R-56, R-57.
- **M9 Layouts & compare** [D]: layout CRUD UI, `lineageId` diffs, compare view.
  - Demo: two variants side by side with highlighted differences.
  - Gate: lineage diff unit tests (including a deleted middle layout); Playwright "compare".
  - Covers R-59, R-60.
- **M10 Hardening**: perf pass (N-01–N-04), the cross-browser smoke tests, Could items if time allows.
  - Demo: the Must-only journey (§1.1) in < 15 min.
  - Gate: Playwright "full journey (Must-only)".

---

## 11. Risks and mitigations

| Risk | Mitigation |
|---|---|
| **Detection fails on the user's real plans** while passing synthetic tests. | R-67 gates on `samples/plans/` when present; the generator covers hatched, light-fill and margin cases; colour eyedropper; ROI; additive region re-run; fast manual drawing. If no real plans arrive, the gap is reported as SOFT on every benchmark run. |
| Real plans use outlined or coarsely hatched walls. | R-68 is promoted to Must automatically when a sample is tagged `outlined` or `hatched-coarse`; manual drawing covers it until then. |
| Shaded areas of the same tone as the walls (the top-hat removes those walls too). | Colour eyedropper path (R-16); R-19 suggests it; synthetic variants with touching shaded areas. |
| Wall junction geometry diverges between consumers. | One shared solid function (§2.1b) built in M0 with tests; nothing else derives faces. |
| Recalibration semantics confuse users. | One rule, a percentage in the confirm dialog, a single undo step, and a toast listing clamped objects. |
| 2D + 3D at 60 fps with live sync. | Warnings re-checked only for dragged items, a spatial index, a shared transient gesture state, instancing for procedural items; the N-01 scripted drag measured from M5 onward. |
| GLB variety. | Explicit W×D×H scaling makes native units irrelevant; a defined orientation pipeline; triangle budgets; an 8-file test set. |
| Large images exhaust memory or canvas limits (Safari). | Header-first size check, 150 MP cap, 8000 px working raster, off-thread decode, texture ≤ GPU max. |
| Undo across entity types. | A single history over the whole project document, built in M1 before features accumulate. |
| Snapping feels sticky. | Screen-space tolerance, priority order, Alt override, no alignment guides in v1. |
| Native/CDN install traps (better-sqlite3 under pnpm 10; library defaults that fetch from CDNs). | N-06 install check; R-04 end-to-end no-external-request test from M0. |

### 11.1 Flags for the architecture phase

- The detection worker must fetch and decode the working raster itself (R-15). A main-thread
  `getImageData` on 8000 px breaks the 50 ms budget.
- The 2D renderer must support **multiple simultaneous instances**: two compare panes plus offscreen
  export.
- One document store drives both views, with transient gesture state separate from committed state
  (R-05e, R-54).
- The wall-solid, snapping, collision and rescale functions are pure and shared by 2D, 3D and the worker.
- Static serving of the pdf.js worker, cMaps and fonts and of the Draco and meshopt decoders; no CDN
  defaults (drei `useGLTF`, `<Environment preset>`).
