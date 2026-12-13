# 04 — Acceptance review (independent)

Reviewer: independent acceptance agent (did not build the app). Branch `apartment-furniture-plann-c40251fc` at
`ad710e0` (Merge WP-60). Date: 2026-12-13. Machine: macOS, Node 24.18.0, pnpm 10.26.1.

## Verdict: **READY WITH MINOR FIXES**

The user's goals are met and the whole journey works in a real browser: create, import, calibrate, detect, fix,
furnish (catalog, custom box, GLB), drag in 2D and 3D, warnings, measure, layouts, compare, export, reload. The UI is
clear and well-guided. One small but real defect should be fixed before handover (blocking issue 1: keyboard
shortcuts act behind open dialogs, and Esc then fails to close the dialog). The e2e gate was not green on my full run
(see Gate results). That looks like timing under machine load, not a product bug, but it should be made robust.

## Gate results

| Gate | Result |
|---|---|
| `pnpm typecheck` | PASS (all packages + root) |
| `pnpm lint` | PASS (631 files, no issues) |
| `pnpm test` | PASS: 104 files, 1395 tests, 10.9 s |
| `pnpm bench` | PASS: "all hard gates PASS". Clean aggregate recall 99.5 %, FP 1.5 %, thickness 99.7 %, openings 95.8 %. Timing at the 4000 px cap: clean-filled-101-cap **4028 ms** (budget 5 s; WP-60 reported 1958 ms), hatched 1986 ms. Real plans: SOFT (no samples). |
| `HVM_E2E_PORT=5280 pnpm e2e` | **FAIL (exit 1)**: 65 passed, **1 failed**, **2 flaky**, 1 skipped (S1 spike), 3.7 min. |

e2e details:
- `m2-trace-apartment` flaky (failed, passed on retry): the known flake another agent is fixing; not chased.
- `m5-furnish` "drag an item from the catalog onto the 3D floor" flaky; `m7-glb` "every kind of model imports" failed
  twice (first: the `__hvm.getDoc` poll timed out after 5 s; retry: hit the 30 s test timeout on its seventh import).
- The trace shows the same thing in all three: right after `page.goto`/`reload` the UI is rendered ("Saved"), but a
  single `page.evaluate` does not return for the whole 5 s poll window. The renderer's main thread is blocked
  (the first 3D frame compiles shaders in software GL), so this is not a missing hook.
- Re-run on their own, `m5-furnish` + `m7-glb` pass 6/6 in 15.8 s; the GLB spec takes 6.5 s instead of 32.9 s. So these
  failures depend on load. The machine was probably busy (another agent was running e2e in parallel), but
  `pnpm verify` is the documented hand-in gate and should not fail like this. See minor issue M1.

## Manual journey (Playwright, headless Chromium, 1440 x 900 and 1280 x 800)

Servers: `HVM_PORT=5380 HVM_DATA_DIR=<scratch> pnpm --filter @hvm/server dev`, and Vite with `HVM_PORT=5380` on
`--port 5480`. The data directory started empty. I took 57 screenshots and looked at every one. All processes were
stopped afterwards, and the working tree is unchanged.

| Step | Result | Notes |
|---|---|---|
| Home (first run) | OK | "Create your first project" with a drop zone, Browse and "Start with an empty project". Clear. |
| New project, blank name | OK | "Give the project a name." shown inline, Create disabled. |
| Import a non-image (`not-image.png`) | OK | Modal: "not-image.png isn't a supported plan file… Nothing was added to your project." with "Choose another file". |
| Import `plan-apartment.png` | OK (159 ms) | The Calibrate tool is active; a banner says "Set the scale…", with "Wrong plan? Replace it". |
| Calibrate (typed `13.6m`) | OK | The 4x magnifier works well. A "How long is this line?" dialog shows "602.2 px"; the status bar shows `1 px = 2.26 cm`, and the 3D view appears with the plan on the floor. |
| Detect walls | OK (313 ms) | Review card: "Good · 14 walls and 9 possible openings", "Accept 14 walls". Accept shows "9 suggested openings" with "Confirm all suggestions"; the result is 6 doors and 3 passages. The 3D walls look right. |
| Fix walls | OK | Selecting the top wall shows 1361.7 cm (true value 1360). Delete, then Cmd+Z, restores it. A new partition drawn with W and its length typed in the inspector works. A door placed with D, with an inspector (flip swing/hinge). |
| Furnish | OK | The catalog has sizes on each card. A bed was added and resized in the inspector. The custom box dialog is clear. GLB import: preview, FRONT arrow, orientation buttons, size fields, "Place it in the layout now", and it is added to the Library. |
| Corrupt GLB | OK message / **bug** | "Couldn't read this 3D file (the GLB header is damaged). Nothing was saved." But **Esc did not close the dialog** and cleared the selection behind it (blocking issue 1). |
| Drag in 2D, R | OK | Piano 1000,450 to 1080,440, then rotated 90°. Live size and distance-to-wall labels. |
| Drag in 3D (Top view) | OK | Bed 975,790 to 1014,819.2, and the 2D view follows. |
| Collision | OK | "1 warning" in red in the status bar; the warnings panel says "Double bed overlaps Armchair by 80 cm"; it clears when the item is moved back. |
| Measure | OK, but see M5 | Two clicks 100 cm apart at 54 % zoom read **125.4 cm**, because the end points snap to the armchair. The hint says snapping is on, but it surprised me. |
| Layouts + compare | OK | Duplicate shows "Layout 1 copy". Compare shows A/B side by side, counts for Only in A/B/Changed/Same, and "Piano only in B" highlighted green. |
| Export | OK | 2D PNG 3583 x 1780 with a title, a numbered legend and a 1 m scale bar (good quality). 3D PNG **810 x 1636 portrait** with the furniture barely visible (M3). The CSV is correct (layout, name, type, source, sizes, position, rotation, colour, warnings, notes; with a BOM). |
| `?` overlay, 1/2/3 views, walk mode (P, W, Esc) | OK | The walk-mode toast explains the controls. |
| Reload | OK | Walls, openings and placements are identical; "Saved" is shown throughout. |
| 1280 x 800 | OK | Nothing is clipped; the 2D pane gets narrow with the Items panel open (as WP-60 noted). |
| Console | Clean | Only `THREE.Clock … deprecated` warnings from react-three-fiber. |

`pnpm install --offline` + `pnpm start` from a **fresh clone** (per README) on Node 24: installs in 11 s, builds, and serves
web + API on one port. OK.

## Goal-by-goal assessment

| User goal | Assessment |
|---|---|
| Web app to plan the placement of household items in an apartment | **Met.** The full plan, scale, walls, furnish, compare and export loop works end to end. |
| Clear, usable UI | **Mostly met.** The step tabs with progress checks, a contextual banner and a hint pill at every step, clear empty states, and readable error messages with what to do next are all well done. Detractors: shortcuts act behind dialogs (B1); stacked toasts cover the 3D view and inspector buttons; label clutter around the selected item; the 3D view frames the whole plan sheet, so furniture is small. |
| Input: top-view floor plan image | **Met.** PNG/JPG/WebP/PDF (page 1); bad files are refused clearly. Detection is proven on generated plans only (real plans SOFT, stated honestly in README). |
| Move things around, import items by size, render them | **Met.** Catalog with W x D x H, custom box, GLB scaled to the entered size; drag/rotate/nudge/duplicate, snapping, live distances. |
| 3D preview with a performant 3D library | **Met.** react-three-fiber/three.js, live-synced split view, drag on the 3D floor, orbit and walk mode. WP-60 perf numbers (p95 ~8 ms with 200 items) are credible; I did not re-run `e2e:perf`. |
| Local only; files stored plainly; SQLite | **Met.** `data/app.db` (WAL) plus `data/plans`, `data/models`, `data/thumbs` as plain files; the server binds 127.0.0.1; the e2e "no external requests" fixture passes. |
| All happy paths work, some unhappy paths covered | **Met for the product.** My manual run and `m10-journey` both pass. Unhappy paths are well covered: bad and oversized files, corrupt/KTX2/external-ref GLB, detection failure, server down (autosave retry), deleted project, missing plan or model file. The e2e gate itself is load-sensitive (M1). |

## Blocking issues

1. **Workspace keyboard shortcuts run behind open modal dialogs; Esc then fails to close the dialog.**
   `installKeyboard` listens on `window` and only skips text fields. With any modal open (custom box, GLB import,
   export, rename, delete confirm) and focus on a button, swatch or `<body>`:
   - Delete/Backspace deletes the selected item behind the dialog (reproduced: 3 placements became 2 with the
     custom-box dialog open).
   - Cmd+Z/Shift+Cmd+Z undo or redo, R rotates, 1/2/3 switch views, and `?` opens the shortcuts overlay under the dialog
     (screenshots 51/52 in my run).
   - Esc matches the "deselect" shortcut and `preventDefault()` is called, so the native `cancel` never fires. The
     dialog stays open (reproduced in the GLB error state, where focus falls to `<body>`) and the selection behind it
     is cleared.

   This is silent data change behind the user's back, and it breaks the most basic dialog gesture.
   **Fix:** at the top of `onKeyDown` in `apps/web/src/editor/keyboard/keymap.ts`, return without `preventDefault`
   while a modal is open. For example, `if (document.querySelector('dialog:modal')) return;`, or a modal-open counter
   maintained by `apps/web/src/ui/Dialog.tsx`. Also move focus into the dialog when `GlbImportDialog` switches to its
   error state (`apps/web/src/import/glb/GlbImportDialog.tsx`). Add an e2e check: select an item, open the custom box
   dialog, focus a swatch, press Delete and Esc; expect the item to remain and the dialog to close.

## Minor issues and polish suggestions (by priority)

1. **M1: the e2e gate is load-sensitive** (`e2e/specs/m5-furnish.spec.ts:21`, `e2e/specs/m7-glb.spec.ts:20`,
   `m2-trace-apartment.spec.ts:153`). The 5 s `expect.poll` on `__hvm` right after navigation, and the 30 s default
   timeout of the seven-import GLB test, fail when the first 3D frame blocks the main thread. Wait for a
   readiness signal (for example, a `data-ready` attribute set after the first 3D frame), raise those polls to
   15–20 s, and give the GLB test `test.setTimeout(90_000)`. Then `pnpm verify` stays reliable.
2. **M2: the recalibration toast's Undo is unguarded** (`apps/web/src/editor/tools/calibrateFlow.ts:148`:
   `run: () => store.getState().undo()`). Within its 12 s lifetime, after any other edit, it undoes that edit instead
   of the recalibration. Use the `docVersion` guard of `pushUndoToast` (`editor/actions/structure.ts`).
3. **M3: the 3D framing and the 3D export show the plan sheet rather than the apartment.** The automatic camera fits
   the whole raster, including the title block and margins, so in Split view and in "3D only" the furniture is small.
   The 3D PNG export copies the pane, which gives a tall portrait (810 x 1636) with an empty top half, and the
   furniture is hidden behind walls. Frame on the wall bounds once walls exist (`view3d/sceneSelectors.ts`
   `selectFramingBounds`), and render the 3D export off-screen at a fixed landscape size (for example 1920 x 1080)
   from a high iso angle (`apps/web/src/export/`).
4. **M4: toasts stack and cover working UI.** Up to four info toasts (6–9 s each) sit over the 3D pane and over the
   inspector's "Save to library" button. Cap visible toasts at two, or collapse older ones.
5. **M5: snapping in the measure tool at low zoom.** Clicks 100 cm apart read 125.4 cm at 54 % zoom, because the
   snap radius is in screen pixels. Show the snap target (a dot or edge highlight) before the click, or reduce the
   radius for Measure. Hide the selected item's distance labels while Measure is active; they overlap the
   measurement ("13 cm" under "80 x 85 cm").
6. **M6: the dominant angle from detection shows as "Snap angle 89.9 deg"** in Project settings for an axis-aligned
   plan. Round to 0/90 within 0.5°, or present it as "Plan rotation".
7. **M7: the Detect walls card covers the top-left of the plan** right where "Choose a region" asks the user to drag.
   Dock it outside the plan or collapse it while drawing the region.
8. **M8: detection quality labels.** `light-fill-209-noisy` is labelled outcome **good** at 58 % recall, and
   `clean-filled-210-noisy` at 76 %. A user is told "Good" while 40 % of the walls are missing. Tie "good" to coverage
   or closed-cycle checks. Timing headroom at the 4000 px cap was thin in my run (4028 ms of 5000 ms).
9. **M9: production builds install `window.__hvm`, including the mutating `mutateDoc`,** and production modules import
   `testing/*` (`store/session.ts`, `plan2d/PlanView.tsx`, `view3d/View3D.tsx`). Product behaviour does not depend on
   the hooks, and the app is local-only, but gate registration behind `import.meta.env.VITE_HVM_CHECKS` or `DEV`.
10. **M10: the server log in `pnpm dev` is raw pino JSON**, which is noisy for an end user. Use `pino-pretty`
    transport in dev, or log level `warn` by default.
11. M11: small things. Item labels overlap when an item is small at low zoom. The 2D fit leaves the plan small (39–54 %
    zoom) in Split view. `THREE.Clock` deprecation warnings (upstream). The CSV `type` column for a GLB item is the file
    name (`multi-mesh.glb`); "model" plus a separate `file` column would be clearer.

## Code spot-check

- **Detection worker host** (`apps/web/src/detection/workerHost.ts`). Solid: the promise never rejects; cancel means
  terminate plus a lazy respawn; there is a 30 s timeout; crash, `messageerror` and late results of superseded runs are
  handled; mask bitmaps of stale runs are closed.
- **Store / autosave / history** (`store/autosave.ts`, `store/history.ts`, `store/session.ts`, `store/loadProject.ts`).
  Single-flight autosave with debounce 300 ms / max wait 1 s, with a sensible error taxonomy. Network and 5xx retry
  with backoff; 404 is fatal with a banner; 4xx is blocked until the next change. There is a follow-up save when the
  document changed mid-flight, a flush on `visibilitychange`, and a `beforeunload` guard. History uses immer patches,
  limit 200, with a merge window. A superseded load returns an inert store, and `useProject` closes it correctly.
  No data-loss path found. The `.catch(() => {})` sites (detection-run log, keepalive flush, missing model asset) are
  best-effort, each commented, and none hides a user-visible failure.
- **Server routes** (`apps/server/src/routes/projects.ts`, `plan.ts`, `gc.ts`). Zod-validated bodies. The plan upload
  sniffs content, checks the extension, pixel count and raster size, cleans up placed files on any failure, and
  re-checks "replaceable" inside the transaction. Saving is last-write-wins with `overwroteNewer` reported (as
  documented). Startup GC deletes only model assets that no library item or placement references, and only counts
  orphan files. Good.
- **Production depending on test hooks:** only the registration (M9), never behaviour.

## README

A user can install and run from the README alone. I verified this on a fresh clone: `nvm use` reads `.nvmrc`
(Node 24), `pnpm install` and `pnpm dev` / `pnpm start` work, and the URL, data location, backup advice, the 10-step
how-to, the limitations and the commands table are clear and accurate. One point for the user: the brief says the
machine has Node 20.19, and the app needs Node 24 (a recorded user decision; the README explains it and the Node
guard prints a clear message). Optional: say in one line at the top of "Run" that the first `pnpm start` takes about
20 s to build.

## What works well

- A complete, coherent product loop that matches the brief closely, with sensible Must/Should scoping.
- Guidance at every step: step tabs with progress checks, a contextual banner ("Set the scale…", "Detect walls
  automatically or draw them (W)", "Drag items from the left panel onto the plan"), and a hint pill for the active tool.
- Calibration is very good: the magnifier, `13.6m`/`420` parsing, and the scale in the status bar.
- Detection is fast (0.3 s for the sample) and its review flow is excellent: "Accept 14 walls" and "Confirm all
  suggestions" each work as one undo step, with an Undo toast.
- Error messages are specific and say what happened to the data ("Nothing was saved / added").
- Live 2D/3D sync, snapping, distance labels, collision warnings with a readable sentence, and a clear compare view.
- The 2D export is print-quality, with a legend and a scale bar. The CSV is complete.
- Clean architecture boundaries; 1395 unit tests plus 69 e2e specs, including a full-journey spec at 1280 x 800.
