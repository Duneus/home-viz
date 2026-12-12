# Plan review — round 2 (delta)

- **Reviewed:** `docs/01-plan.md` draft v2 and `docs/reviews/01-plan-changes-r1.md`, checked against the r1
  blockers (B1–B10) and `docs/00-brief.md`
- **Scope:** checks that each r1 fix is adequate and looks for problems the revision introduced. Settled rulings
  are not reopened.
- **Date:** 2026-12-12

---

## 1. Verdict: **APPROVED WITH CHANGES**

The revision resolves B1–B10. Every change the changelog lists is in the plan. The shared contracts are now
precise enough for parallel tracks to start from: §2.1, R-05, R-13/R-14, R-35/R-36 and `lineageId`.

The revision introduced **two blockers**. Both are in the §4 detection text, and both are small text fixes.
R2-1 comes from two of my own r1 requirements working against each other.

- Apply R2-1 and R2-2 as specified below, then proceed to architecture.
- No r3 is needed, unless the author picks the alternative in R2-1. In that case a quick check of the scoring
  text is enough.

The coordinator also has one action outside the plan (§5): ask the user for real plans now.

---

## 2. Status of the r1 blockers

| r1 | Status | Notes |
|---|---|---|
| B1 Wall geometry | **Resolved** | §2.1 can be implemented as written. It defines joins, the three cap rules (L-joins, T-attachments and nodes of 3+ walls), one shared function, the side and hinge convention with a worked example, edit semantics, and holes-only 3D. A few edge cases are in §4, items 3–5. |
| B2 Calibration | **Resolved** | Nothing exists before calibration. Rescaling is one rule applied to every layout, with clamping, re-fitting, a result toast and a percentage in the dialog. |
| B3 Detection gate | **Resolved in the plan** | R-18 covers synthetic filled and hatched plans; ground truth runs through openings. R-67 is a hard gate whenever samples exist, but if `samples/plans/` stays empty the r1 risk remains (see §5). |
| B4 Algorithm gaps | **Partly resolved** | (a), (d) and (e) are resolved. (b) and (c) were re-specified incorrectly (R2-2). (f) as written causes R2-1. |
| B5 Re-run | **Resolved** | Re-runs are additive with duplicate suppression; walls and openings can be multi-selected; the auto→manual flip is gone. |
| B6 Undo/autosave/sync | **Resolved** | Two small clarifications, in §4 items 1–2. |
| B7 GLB | **Resolved** | Pipeline order, rotation stored as one of 24 quaternions, oriented bbox, immutable orientation, asset plus library item, `.gltf` stored as uploaded, heuristic removed. |
| B8 Data model | **Resolved** | `lineageId`, a default layout in M0, and the missing fields. |
| B9 Contradictions/gating | **Resolved** | One nit: R-66 timing (§4 item 7). |
| B10 Scope | **Resolved** | Every priority change was applied as ruled. |

---

## 3. Remaining blockers

### R2-1. The accuracy gates assume gap bridging, which only ships with R-21 (Should)
**Problem.** R-18 scores against ground truth that runs *through* openings (my r1 B3d). But R-21 and §4.3 step 7
turn gap bridging off unless R-21 ships (my r1 B4f). Bridging joins the two wall pieces on either side of a door
or window gap. If R-21 slips:

- **Recall falls short.** Every door and window is missing from the output, typically about 15–20 % of an
  apartment's wall length. R-18's ≥ 90 % recall becomes unreachable, and R-67's ≥ 80 % becomes marginal.
- **No plan can reach Good.** No room or outline closes, and Good needs a closed cycle. Every door jamb also shows
  a red dangling endpoint.
- **Corners next to doors break.** §4.3 step 9 prunes jamb stubs shorter than 30 cm, because they are joined at
  one end only.
- **A Must already depends on R-21.** R-17 (Must) displays R-21's suggested openings in the proposal layer.

So a Must gate quietly depends on a Should feature.

**Required change (recommended).** Promote R-21's core to **Must**:
- gap bridging;
- suggested openings (`status=suggested`, dashed in 2D, not holes until confirmed);
- confirming by choosing the type in the inspector, and dismissing with Delete.

Keep only the image-evidence door/window guess as Should, with "door" as the default type. Delete the "if R-21
is not shipped…" clauses in R-21 and §4.3 step 7.

The cost is small: bridging is already in the pipeline, `Opening.status` exists, and the opening inspector and
Delete already exist (R-23/R-24).

**Alternative**, only if R-21 must stay Should. Define a no-bridging mode:
- recall and precision exclude the ground-truth opening spans;
- the Good cycle test treats collinear gaps of 50–250 cm as closed;
- step 9 keeps stubs that face such a gap.

The author must then accept that every window needs a hand-drawn wall piece before it can be placed.

### R2-2. Two §4 morphology steps are specified wrongly
**(a) Over-thick removal (§4.2 step 2).**

The text says "remove connected regions whose interior DT exceeds 0.75 × max thickness". Both plausible readings
fail:
- **Read literally**, it deletes every connected component that contains a thick spot. The wall network is
  usually one component, so a single shaded balcony or tiled bathroom touching the walls deletes *all* walls.
- **Read as removing only pixels with DT > 0.75 × max**, it leaves a ring about 0.75 × max wide around each
  blob, which skeletonises into false walls.

The generator has no shaded areas touching walls, so the synthetic gate would catch neither failure.

**Required change.**
- Specify the step as a white top-hat: `mask := mask − opening(mask, disk ⌀ 1.5 × max)`. That is: erode by
  radius 0.75 × max, dilate back by the same radius, then subtract. Never remove whole components, and never
  remove only the eroded core.
- Add a generator variant with shaded or tiled floor areas that touch walls.
- Walls bordering a shaded area of the same tone are still eaten by the top-hat, and picking the wall colour is
  the fix. Add "pick the wall colour" to R-19's suggestions for this case.

**(b) Hatch consolidation (§4.1 step 4) contradicts its own gate.**

- **The closing is far too small.** The closing disk is 0.6 × *min* thickness: 3 cm by default, which is about
  2 px at 1.5 cm/px.
- **The gate expects much wider spacing.** The step claims, and the gated "clean hatched" variant uses, stroke
  spacing up to 0.6 × *wall* thickness: for example 15 cm for a 25 cm wall.

As written, the gate cannot pass.

Do **not** fix this by enlarging the closing. At 10–15 cm it fuses text, dimension lines and furniture symbols
into wall-thick blobs that survive the opening step. Coarsely hatched walls are really outlined walls with strokes
inside.

**Required change.**
- Keep the closing for *fine* hatching only (spacing ≤ about 2 working px, roughly 3 cm). Limit the R-18-gated
  hatched variant to fine hatching.
- Handle coarse hatching with R-68's band pairing, ignoring strokes inside a paired band. On synthetic plans it
  is reported, not gated.
- Real hatched plans still gate through R-67, the same way outlined ones do.
- Change the §4 scope line from "solid, grey, coloured or hatched" to say "finely hatched".

---

## 4. New non-blocking clarifications

Each one is a one-line edit for the author and needs no re-review.

1. **R-05(b), undo across layouts.** A step that touches several layouts, such as recalibration, switches
   layouts only if it doesn't touch the active one.
2. **R-02 / R-05(c), view state.** Say that view state is persisted (debounced) even though it is outside
   history. The restore in §5.1 depends on it.
3. **§2.1(b), the "no overlap" rule.** Limit it to joined walls. Unjoined crossings and partly duplicated R-20
   proposals can overlap. Alternatively, trim each proposal to the part not already covered.
4. **§2.1(b), nodes of 3+ walls.**
   - These nodes need the same near-collinear fallback as 2-wall nodes, because parallel faces don't intersect.
   - At an end with several joined walls, clear length should subtract the *largest* half-thickness, not the sum.
5. **§2.1(d), detaching a joined endpoint.** There is no way to do it, because all coincident endpoints move
   together. Add Alt+drag on a selected wall's endpoint handle to move only that endpoint, consistent with Alt
   turning snapping off.
6. **R-57, walking through windows.** "Openings don't [block]" now lets the walker pass through windows.
   Restrict it to doors and passages, as v1 said.
7. **R-66, file names.** The 3D PNG ships in M4, so its file-name rule has to land in M4 as well.
8. **R-30, bed defaults.** With the default H = 50, "headboard 50 % of H above the mattress" puts the mattress
   top at 25 cm. Make the bed default H about 100, meaning total height including the headboard.
9. **R-67 / §4.6, ground truth.**
   - Let the ground-truth JSON carry colour samples next to the ROI, since picking a colour is part of R-16's
     default path.
   - Have the dump script also save the working-raster PNG, so the benchmark never re-derives it. Rasterising a
     PDF outside the browser needs pdf.js plus a native canvas.
   - Define the ROI for hand-traced projects, for example the wall bbox plus 50 cm.
10. **§4.7 / R-22, project defaults on re-run.** Accepting an additive region re-run overwrites the project's
    default thickness and dominant angle with that region's statistics. Set them on the first Accept only.
11. **R-51, drag labels.** Drag labels appear in the 2D view for any drag in progress, including one started in
    3D, because gesture state is shared (R-54). Labels in 3D are only a Should, so the Must-only journey (step 8)
    should check the labels in the 2D view.

---

## 5. Coordinator action (outside the plan; needed before M3 integration)

R-67 only takes effect if `samples/plans/` has plans in it. Ask the user now for:

- **3–5 plans they will actually use**, including their own apartment, each with one known dimension;
- **who will trace the ground truth after M2.** If the user traces their own apartment in the app, that doubles
  as real usage.

Without this, the real-plan gate stays SOFT. The r1 risk then stays open: detection passes on synthetic plans and
fails on the user's own.
