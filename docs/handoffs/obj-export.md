# Hand-off: 3D model export (Wavefront OBJ)

Header **Export > 3D model (.obj)**: ONE `.zip` (`<project>-<layout>-obj-YYYYMMDD.zip`) with `<name>.obj`, `<name>.mtl` and
the textures, for Blender, SketchUp, MeshLab and the like. Branch `worktree-agent-a809018f4011cddf2`, based on `4987b0c`.

## 1. What was built

All new code is in `apps/web/src/export/obj/`:

| File | Role |
|---|---|
| `exportObj.ts` | The menu action: needs the 3D view (same info toast as the PNG), waits for models and the plan picture, builds the input from the store, streams the zip, downloads it, toasts item count and size.. |
| `buildExportScene.ts` | The export-only scene as a generator of top-level objects: `Walls`, `Floor`, then one group per placement. Pure data in (`ObjSceneInput`), nothing read from the live scene. |
| `expandInstances.ts` | `expandInstance(s)`: an `InstancedMesh` instance becomes a mesh with a **cloned** geometry, the instance matrix and the mesh's world matrix applied (mirror-safe winding), a tinted material clone when the instances carry colours. `disposeExpanded` frees the clones (never the shared geometry or material). |
| `objWriter.ts` | The OBJ text writer (generator of chunks, one object each). |
| `materials.ts` | `MaterialRegistry`: unique sanitised names, MTL text. |
| `names.ts` | `sanitizeName`, `UniqueNames`. |
| `textures.ts` | PNG encoding of the plan picture and of model textures (browser only: `OffscreenCanvas`). |
| `modelExport.ts` | `createModelExport` (OBJ chunks + `finish()` for MTL, textures, stats) and `exportModelToStrings` (the synchronous twin used by the tests). |

Other changes: `exportItems.ts` (menu entry `obj`), `@hvm/domain` `exportFileName(..., 'obj', ...)` gives `.zip` and
`foldDiacritics` is exported (shared with `slugify`), `wallsGeometry.ts` exports `DEFAULT_SIDE`/`DEFAULT_TOP`/`Rgb`,
`e2e/support/unzip.ts` (a 40-line zip reader on `node:zlib`, so the e2e package needs no dependency), README export step.
Zip packing: `fflate` from `three/addons/libs/fflate.module.js` (streaming `Zip` + `ZipDeflate` level 3; PNGs stored).
No new npm dependency.

## 2. Decisions

- **Own OBJ writer, not three's `OBJExporter`.** The exporter cannot switch materials inside one object (a sofa has parts of
  different shades, walls have side and top colours), writes no `mtllib`, does not fix mirrored winding, and puts vertex
  colours into `v` lines (non-standard). Instancing is handled by expanding every instance into its own mesh first
  (requirement 2), which the writer then reads like any scene.
- **Instances are rebuilt per item, not read back from the live layers.** The live `InstancedMesh`es carry no item identity
  and their instance colours include the red warning tint. Each item gets tiny export-only `InstancedMesh`es filled by the
  SAME functions the live scene uses (`fillPartInstances`, `fillModelBoxInstances`, `composeItemBox`), without the warned
  set, then expanded. So positions, rotations and sizes are what the 3D view shows, without the tint. Expansion is lazy
  (one item at a time, disposed before the next), so 200 items x big models never hold all clones at once.
- **What is exported:** the active layout's placements (catalog, custom boxes, GLB models), the merged wall geometry at FULL
  height (never the cutaway, even when the cutaway toggle is on) with door/window/passage holes (confirmed openings; suggested
  openings are not holes, as on screen), a floor. Not exported: UI layer (selection, gizmos), labels, measure overlays,
  warning tint, previews/ghosts, grid, lights, cameras. The "Model file missing" hatched placeholder becomes a plain box of
  the item's size in the item colour (and the toast says how many).
- **Floor:** one quad at y = 0 over the apartment's footprint (walls and items, no margin, so the vertices span exactly the
  apartment). With "plan on the floor" on it carries the plan picture as `map_Kd`, cropped to the picture's extent (UVs stay
  in 0..1). The live scene's 1 m margin and the second lifted plane are not reproduced (a coplanar-ish 2 mm layer
  z-fights in other programs).
- **Plan texture:** done, it was easy and reliable: the raster's 3D texture bitmap (<= 4096 px) is drawn flipped back to
  its natural orientation (the bitmap is stored upside down for the GPU) and encoded as PNG; UV origin is OBJ's
  bottom-left. Verified by rendering the export (room labels read upright, left to right).
- **Model textures:** also done (base colour map only), at most 2048 px, PNG. glTF UVs run downwards, so v is written as
  `1 - v` when the texture has `flipY === false`. Verified with a checker GLB (red upper half stays on top). A texture that
  cannot be read back is dropped and the material keeps its colour.
- **Colour space:** three keeps colours as linear RGB. `Kd` = those linear values (white for textured materials), which is
  what Blender's importer wants (it uses `Kd` as the scene-linear base colour; Blender's own exporter writes linear too).
  Programs that read `Kd` as display values show it somewhat darker. Unnamed materials are called `Color_<sRGB hex>` so the
  intended colour is readable. `d` = opacity (1 unless the material is transparent), `Ns = (1 - roughness)^2 * 1000`
  (inverse of Blender's `roughness = 1 - sqrt(Ns/1000)`), `Ks 0.5`, `Ke` for emissive, `illum 2`, plus `Pr`/`Pm`
  (roughness/metalness, read by Blender; others ignore them).
- **Naming:** objects `Walls`, `Floor`, and `<SanitisedName>_<n>` where n is the item's number in the 2D legend and the CSV
  (`Sofa_3`). Sanitising keeps ASCII letters, digits and `_` (accents folded, `Łóżko` -> `Lozko`, other scripts -> `Item`),
  uniqueness is enforced case-insensitively (`_2`, `_3`, ...). Materials: GLB material names sanitised and made unique,
  procedural ones `Color_RRGGBB`; identical looks share one entry.
- **Header:** `# Home Viz Maker - 3D model export`, project, layout, `# Units: metres, Y-up`, ISO date, then `mtllib`.
- **Units/orientation:** metres, Y up, same frame as the scene (plan x -> x, plan y -> z). Blender's importer defaults
  (forward -Z, up Y) are right.
- **When it works:** needs the 3D view (info toast otherwise). If model files or the plan picture are still loading it waits
  up to 20 s (toast "Waiting for the 3D models..."), then fails with "Export failed: the 3D models are still loading..."
  (existing error toast). Nothing at all to export (no walls, no items): info toast. Success toast: item count and size.
- **UI stays responsive:** text goes to the compressor in 256 KB pieces and the main thread is given back every 12 ms.

## 3. Performance (perf scene: 200 placements incl. 20 distinct multi-mesh GLBs, 150 walls, 4000 x 3200 px plan)

Headless Chromium, click to download event: **199 - 232 ms** (3 runs), longest long task **52 - 56 ms**. Result: 638 KB zip,
2.2 MB OBJ, 202 objects, 84 materials, 1051 `usemtl` runs. (Run with the throwaway spec built from `perf-drag.spec.ts`'s
`seedN01`; not committed.)

## 4. Tests

- `apps/web/test/export/objExport.test.ts` (node): name sanitising and uniqueness; instance expansion (N instances give N
  meshes with the right world bounds, world matrix, source untouched, own geometry, tint baked into a material clone and
  only the clone disposed, mirror winding); MTL generation (linear Kd, d, Ns, illum, unique names, `map_Kd` only with a
  file); document export (header, `mtllib`, Walls/Floor/items, every `usemtl` defined); **OBJLoader round trip** (object
  count and names, bounding box within 1 mm of the source scene, each item at its position and within its footprint);
  model placements from templates and as boxes when missing; holes for openings; plan floor UVs; 200 items + 20 models.
- `packages/domain/test/export.test.ts`: `.zip` name, `foldDiacritics`.
- `e2e/specs/m6-arrange-export.spec.ts`: new step downloads the zip, unzips it, checks the file set, header, objects
  (`Walls`, `Floor`, `Wardrobe_1`, `Chest_of_drawers_2`), vertex extents against the apartment fixture's walls (x, z, tallest
  wall), the wardrobe's 100 x 60 x 200 cm and position, `mtllib`/`usemtl` resolution; new test: the entry shows the "Open the
  3D view" toast when the 3D view is closed.
- Manual check: exported a furnished apartment (19 catalog and model items, plan floor, a textured GLB), loaded it with
  `OBJLoader` + `MTLLoader` in headless Chromium and looked at the screenshots: walls with openings, floor with the plan,
  every item in place and recognisable, texture upright. Throwaway scripts live in the session scratchpad.
- `blender` is not installed on this machine, so no headless Blender import was run.

## 5. Known limits

- Vertex colours of GLB models are not exported (only the material colour); only the base colour texture is, with no
  `KHR_texture_transform` and no normal/roughness maps; alpha-masked materials are not cut out.
- Door leaves, window glass and the door-swing arcs are not modelled (nor are they in the 3D view); openings are holes.
- Skinned/animated models are in their bind pose (as in the live view).
- No vertex sharing: every mesh writes its own vertices (simple and robust, bigger files than strictly needed).
- Colour: see "Colour space"; SketchUp reads `Kd` as display values and shows flat colours slightly darker.
- Unit tests cannot run `OffscreenCanvas`, so the texture encoders are covered by the manual check only.
