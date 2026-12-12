# Final validation review: plan v3, architecture v3 and the hand-offs so far

- **Reviewed:** `00-brief.md`, `01-plan.md` v3, `02-architecture.md` v3, all of `reviews/*`, and the hand-offs for WP-00,
  01, 02, 03, 04a, 04b, 05, 08 and 10a. I also spot-checked code where a hand-off claim mattered: the autosave
  timeout, the toast plumbing, the post-op validation flag, the generator's opening placement and the bench ROI fix.
- **Settled, not reopened:** every user decision and every ruling from the earlier reviews (Node 24, no real samples
  for now, R-67 soft, R-68 Should, Canvas2D, whole-document saves, immer patches, additive re-run, and the rest).
- **Date:** 2026-12-12.

## Verdict: **SOUND WITH CORRECTIONS**

The design will deliver the brief. Every user goal has a home:
- image input with calibration;
- auto-detection with manual fixing;
- catalog, box and GLB items sized by W×D×H;
- 2D/3D drag with snapping and warnings;
- a 3D view built to stay fast (merged walls, instancing, `frameloop="demand"`);
- layouts and compare;
- exports;
- SQLite plus plain files.

The Phase 1–2 packages that have landed are solid, and their measured numbers hold:
- geometry: 0.8 ms for 150 walls;
- S2 detection: about 2.4 s at 4000×3000;
- S4 immer: about 0.3 ms per move.

None of the six items below is a redesign, and each is small. Three of them are about how detection meets real plans,
which is where the product is most likely to disappoint. The others close integration and data-integrity gaps before
the UI packages build on them.

---

## Must-fix

### 1. Doors next to corners break detection (WP-04a generator, WP-04b step 5)
**Problem.**
- The generator keeps every opening at least 20 cm from a junction face (`placeOpenings`: `lo = stop + half + 20`).
- Real plans often put doors 0–15 cm from a corner.
- In that case the short stub between the corner and the door is lost. Either spur pruning removes it (< 1.5 T), or
  the rule "prune < 30 cm unless joined at both ends" does.
- Without the stub there is no collinear partner, so §4.3 step 7 never bridges the gap. The wall ends in a red dangling
  dot, there is no suggested opening, and the outcome often drops to Partial.
- This happens several times per apartment, and the synthetic gate is blind to it.

**Correction.**
- **WP-04a:** let about 30 % of doors sit 0–15 cm from the junction face, including 0 cm (door jamb against the
  perpendicular wall). Keep them in `GATED_SET`.
- **WP-04b:** add an **end-gap bridge** to `mergeAndBridge`/`joinCorners`. For a free end, cast a ray along the wall's
  own direction. If the ray hits another wall's centre-line or face within 50–250 cm, and mask support along the gap is
  low, extend the wall to that wall (tee or node) and emit a `GapPx` for the gap.
- Unit-test both cases: 0 cm and 10 cm stubs.
- Do this during session 2 tuning, before the R-18 gate is declared passed.

### 2. Ask the user one question about wall style before tuning (coordinator, before WP-04b session 2)
**Problem.**
- "No real plans" was accepted to avoid asking for ground truth.
- But one fact decides whether the default path works at all on the user's plans: are their walls **filled**, or
  **outlined/coarsely hatched**?
- Many developer plans at 1:100 hatch masonry at 10–20 cm spacing, which is R-68 territory. If the user's plans are
  like that, detection will fail on every plan and R-68 has to be built.

**Correction.**
- Ask once: "Could you share one floor-plan image (no tracing needed), or tell us whether walls are solid fills,
  hatched, or double lines?"
- If the answer is hatched or outlined, apply the existing rule: R-68 becomes Must, and WP-04b step 7 runs before
  M3 integration.
- This reopens no decision. It is the input the R-68 rule was written to wait for.

### 3. Promote opening type "passage" to Must (WP-20, used by WP-21)
**Problem.**
- Detection bridges gaps of up to 250 cm (R-21), which in practice means open kitchen and living-room openings.
- With only door and window available to confirm, the user has three options, all wrong:
  - confirm the gap as a door, which draws a 200 cm swing arc and triggers false "Blocks door" warnings;
  - delete it, which leaves a solid wall;
  - leave it suggested, which keeps it a solid wall in 3D and in walk mode.
- `passage` already exists in the type, `OPENING_DEFAULTS`, geometry, 3D holes and walk rules. Only the UI is missing.

**Correction.**
- Make R-24 "type passage" Must.
- The opening inspector's type select offers door, window and passage.
- The 2D openings layer draws a passage as the gap only.
- No contract change is needed.

### 4. Placing an opening must slide it before it shrinks (WP-06 `placeOpening`, WP-20 door/window tools and `openingDrag`)
**Problem.**
- WP-01's `fitOpening` deliberately only shrinks, and its hand-off says so (deviation 3).
- If `placeOpening` or the hover preview call it directly, a door clicked near a corner silently becomes 45 cm
  instead of 80 cm. That breaks R-24 ("openings stay within the clear span") in the main journey.

**Correction.**
- **WP-06:** before calling `fitOpening`, `placeOpening` clamps `offsetCm` so the full width lies inside the free
  interval nearest the requested centre.
- **WP-20:** the preview and opening drag use the same clamp. Opening drag clamps the offset and never shrinks.
- Shrinking stays reserved for R-25 edits (wall shortened, recalibration).
- Test: an 80 cm door clicked 10 cm from the clear-span start is placed at full width with its edge at the span start.

### 5. Two toast systems, and nobody owns the workspace bootstrap (WP-10b, plus a minimal WP-10a edit)
**Problem.**
- WP-10a raises project toasts into `AppState.toasts` via `pushToast`. Nothing renders them.
- WP-03 built a separate, rendered `ui/toastStore` (`showToast`), mounted in `main.tsx`.
- The two hand-offs each ask the other side to adopt theirs.
- The same gap applies to WP-10a's wiring list, which asks for all of this:
  - `loadProject`/`closeProject`;
  - `AppStoreProvider`;
  - the load-failure page;
  - the 404 banner;
  - `ShortcutOverlay`;
  - `setToolContextProvider`.
- That list is addressed to WP-03, which is finished, and to WP-10b. WP-03's route renders `WorkspaceScreen`, which
  WP-10b owns.
- Without a decision, these will be the user-visible toasts that never appear:
  - R-13's recalibration result;
  - R-25's undoable delete;
  - autosave's "Changes can't be saved";
  - the detection notices.

**Correction.**
- **One rendering path: WP-03's `ToastRegion`.**
- In WP-10a's `sessionSlice`, a coordinator-assigned two-line edit makes `pushToast` forward to `showToast`:
  - map `warning` to `error`, or add a `warning` kind to `ToastKind`;
  - map `ttlMs` to `durationMs`;
  - map `action.run` to `onClick`.
- Then remove `toasts` from `AppState`, or leave it unused. Note this in A§7.1.
- **WP-10b explicitly owns the whole workspace bootstrap in `WorkspaceScreen`:** load and close, the provider,
  `ServerUnreachable` / 404, the "no longer exists" banner, the overlay mount and the tool-context provider.
- Add both items to WP-10b's DoD.

### 6. Validate the document after every op in all builds (WP-10a, one line in `docSlice.ts`)
**Problem.**
- Saves send the whole document, and the server validates it with zod.
- In production builds (`pnpm start`) post-op validation is off. A single bad field from any later package therefore
  makes the server reject **every** later save of that project, from the faulty op onwards, not just the bad op.
  Edits then live only in memory.
- A§7.2 skipped validation in production to save an estimated 10 ms. S4 measured **1.9 ms** per commit. Gesture
  frames are unaffected, because validation runs on commit only.

**Correction.** Set `checksEnabled = () => true`, or keep the flag but default it on. A bad op is then rejected at its
source, with a toast naming it, and the project stays saveable.

---

## Should-consider

**UX in the main journey**
- **Confirm all suggestions (WP-21).** Add a "Confirm all suggestions" action, using `guessedType` and passage for
  gaps over about 120 cm. Without it, an apartment's 10–15 suggested openings each need select → type, and until then
  3D shows no doors at all.
- **Show 3D by default (WP-00 defaults; coordinator edit).** Default `viewMode` to `'split'`, or switch to split
  automatically the first time walls appear. With today's `'2d'` default, a new user may never find the 3D view the
  brief asks for.
- **3D before calibration (WP-11).**
  - Before calibration, show "Set the scale first" in the 3D pane.
  - At the first calibration, reset `camera3D` to null. Today, a camera set while the plan is uncalibrated (1 px = 1 cm)
    is kept unscaled.
- **Length labels (WP-20).**
  - Show a live length label on the wall-chain rubber band.
  - Show the length on the selected wall in 2D.
  - Hand-fixing detected walls without visible lengths is slow.
- **Key repeat (WP-10a).**
  - Today, holding Mod+D creates dozens of duplicates, holding R spins the item, and holding Delete deletes repeatedly.
  - Ignore `e.repeat` for every shortcut except arrows and undo/redo.
- **Wrong plan upload (WP-02 / WP-10c, optional).** Allow replacing the plan while `calibration === null`. Today a
  wrong upload means deleting the project (409, §9).

**Detection realism**
- **Generator before tuning (WP-04a follow-up, before WP-04b session 2):**
  - switch `synth/solids.ts` to `computeWallGeometry` and `bench/topology.ts` to `buildTopology` (WP-01 has landed);
  - render the clean set with 2× supersampling (antialiased edges), so the tuning doesn't overfit to aliased
    1-bit-like images.
- **Stale hand-off note (coordinator).** Mark WP-04a hand-off §3.2 ("detector output is ROI-relative") as superseded
  by commit 837f47f (absolute world cm), so WP-21 doesn't follow it.

**Integration hygiene**
- **One HTTP client.** Later packages should call WP-03's `api/endpoints.ts`. Retire `store/projectApi.ts` once
  WP-10b wires the session; WP-03's client already honours the caller's `AbortSignal`, so autosave's 4 s timeout still
  holds.
- **Skipped tiny walls (WP-01 deviation 1).** Every consumer (WP-07, 11, 20, 21) must tolerate
  `geo.solids[id] === undefined` for walls shorter than 1 cm. Put that sentence in their task prompts.
- **Draw calls for GLB models (WP-41).** When building each asset's unit template, merge its meshes per material
  (`mergeGeometries`). Twenty multi-mesh models otherwise reach hundreds of draw calls, doubled by the shadow pass,
  which is the main threat to N-01.

**Cuts that reach a working product sooner**
- WP-41: drop the "model bounds changed" badge and the bbox re-check (A§7.9). It is gold-plating.
- WP-21: defer `dump-fixture.ts` until the user actually supplies a real plan. It has no input today.
- WP-30: make dropping from the Items panel **into the 3D canvas** a Should. Drop into 2D plus "Add" covers R-33.
- WP-50: make walk mode's drag-to-look fallback a Could. Walk mode itself is Should.

---

## Checked and found fine

- **Brief coverage.** Every brief decision maps to a requirement, a contract and a work package (WP). The scope cuts
  from the earlier reviews are consistent with the brief.
- **Conventions.** Plan y-down maps to three.js with `rotation.y = −θ` and front = +Z. I re-derived both and they are
  correct. The 2D camera is stored in raster px, so it survives recalibration.
- **Undo and live sync.**
  - Immer patches with absolute gesture ops, and preview == commit tested for all 7 gesture kinds.
  - Merge rules, R-05b layout switching, and pruning after undo.
  - S4: full preview document at about 0.3 ms per move, so no fallback is needed.
- **Autosave.** Has its own 4 s abort (`REQUEST_TIMEOUT_MS`), independent of WP-03's 120 s client timeout. The error
  taxonomy, the 404 handling, `beforeunload` and the navigation guard all work, including on `popstate`.
- **Geometry contract (WP-01).** Mitres, tees and degenerate cases, with convexity and finiteness properties at up to
  5000 runs, and 0.8 ms for 150 walls. `clearSpanOf` avoids full geometry on drafts.
- **Detection core (WP-04b).** S2 passes with headroom. `runDetection` never throws, verified by fuzzing. The additive
  filter joins at exact coordinates. Output is absolute world cm, and the bench fix in 837f47f matches it.
- **Benchmark (WP-04a).** Metrics follow A§9.4, gates are verified with oracle, jittered and broken detectors, and the
  real-plan path is SOFT as decided.
- **Server (WP-02).**
  - Meta-first multipart, atomic writes, size and magic checks, and GC at startup only.
  - Migrations with backup, and a refusal to start on a corrupt database.
  - Host guard and a traversal-proof file route.
  - 84 integration tests.
- **Local-only (R-04).** The context-level fixture is proven against a worker `fetch`. Vendor files are copied, drei
  is banned via Biome, and the UI uses system fonts.
- **Node 24 guard** before better-sqlite3 loads, in the server, the dump script and Vitest.
- **Items and layouts domain (WP-05, WP-08).**
  - R-30 containment property, and the GLB orientation closure and normalisation.
  - `duplicateLayout` keeps `lineageId` while Mod+D mints a new one. This is correct per R-59/R-60, and WP-08 rightly
    ignored the coordinator's contrary wording.
  - The deleted-middle-layout diff.
  - Ops validate before mutating.
- **3D approach.** Merged wall mesh with holes as sill and lintel prisms, two instanced meshes for procedural parts,
  OBB picking and on-demand frames. This is adequate for N-01 on an M1-class laptop, given the GLB note above.
- **Seams and ownership.** Registries are frozen, and WP-00's stub policy (no-op components, throwing functions) lets
  parallel packages start safely. The deviations recorded so far are additive and harmless, apart from the items
  above.
