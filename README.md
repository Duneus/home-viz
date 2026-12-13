# Home Viz Maker

Plan where the furniture goes before you buy or move it. Import a floor plan of your apartment, set the scale, let the
app find the walls (or draw them), then place a bed, a sofa or your own 3D models room by room, see it in 3D, compare
layouts and export pictures and an item list. Everything runs on your computer: no account, no cloud, no CDN
requests, it works offline.

## Prerequisites

- **Node 24.** The repository has an `.nvmrc`, so with [nvm](https://github.com/nvm-sh/nvm):
  ```sh
  nvm install 24
  nvm use          # reads .nvmrc
  node -v          # v24.x
  ```
  Node 20 is not enough: the SQLite driver (better-sqlite3 13) crashes on it. The server, the fixture tool and the
  tests check the version first and stop with a clear message instead.
- **pnpm 10** (the exact version is pinned in `package.json`): `corepack enable` or `npm install -g pnpm@10`.
- A current **Chrome** (the main target). Firefox and Safari are smoke-tested. Use a window of at least 1280 x 720.
  Mouse and keyboard, no touch.

## Install

```sh
pnpm install
```

Nothing compiles: the SQLite driver ships a prebuilt binary. pnpm prints a harmless "cyclic workspace" warning and lists
better-sqlite3 as an ignored build; both are expected, do not approve the build.

## Run

```sh
pnpm dev
```

Then open **<http://127.0.0.1:5173>**. (`pnpm dev` starts Vite on 5173 for the web app and the API server on
127.0.0.1:5174; the browser only talks to 5173.) Stop it with Ctrl+C.

For a single process that serves the built app and the API on <http://127.0.0.1:5174>, run `pnpm start`. It builds the web
app first.

## Where your data lives

Everything is in the **`data/`** folder at the root of the repository (git-ignored), created on first start:

| Path | What |
|---|---|
| `data/app.db` | SQLite database (WAL mode: projects, walls, openings, layouts, items, library, settings) |
| `data/plans/` | the plan images you imported (the original and the working copy) |
| `data/models/` | the 3D models (.glb) you imported |
| `data/thumbs/` | project and item thumbnails |
| `data/tmp/` | uploads in progress |

Back it up by copying the folder while the server is stopped. To keep the data somewhere else, start with
`HVM_DATA_DIR=/path/to/folder pnpm dev`. Deleting a project from Home removes it; the files nothing refers to any more are cleaned up the next time the server starts. The server only listens
on 127.0.0.1, so nothing is reachable from other machines.

## How to use it: the first apartment in ten steps

1. **Create a project.** On Home press **New project** (or drop a plan image straight onto the page) and give it a name.
2. **Import the plan.** Drop a PNG, JPG, WebP or PDF on the plan area (or press **Browse**). A PDF uses its first page.
   A wrong file can be replaced until the scale is set.
3. **Set the scale.** In **Calibrate** (C) click both ends of a length you know (a wall, a printed dimension; a magnifier
   next to the pointer helps you hit the exact spot), type the real length (`420` cm or `4.2m`) and press Enter. The status bar then shows `1 px = 0.84 cm`. Check it with the
   **Measure** tool (M). Everything after this is in true centimetres.
4. **Find the walls.** Press **Detect walls**, optionally drag a box around the drawing (to leave out the legend and
   title block) and press **Run detection**. Review the proposal on the plan (orange walls are uncertain) and **Accept**.
   Then **Confirm all suggestions** for the doors, windows and open passages it guessed, or click an amber gap to choose
   its type. Everything is one undo step.
5. **Fix and complete.** Delete a false wall (Delete), drag a corner to close a gap, draw a missing partition with
   **Wall** (W; click points, Enter to finish; select a wall to type its exact length), and place **Door** (D) and
   **Window** (N). The 3D pane next to the plan follows every change.
6. **Move on to Furnish.** Click **2 Furnish** at the top and rename "Layout 1" from the layout menu if you like.
7. **Add furniture.** The left panel has the **Catalog** (beds, sofas, wardrobes, tables ...; click or drag onto the
   plan, then type the real width, depth and height in the inspector), **Custom box...** (any named, coloured box) and
   the **Library**: **Upload GLB** takes a `.glb` model, lets you stand it upright, face the FRONT arrow and enter its real
   size. Anything can be saved to the library and reused in other projects.
8. **Arrange.** Drag items in the plan, or on the floor of the 3D view. They snap flush to walls (hold Alt to turn
   snapping off) and show distances to the walls while you drag. R rotates by 90 degrees, arrows nudge, Ctrl/Cmd+D
   duplicates, Ctrl/Cmd+Z undoes. A red outline and the warnings list (bottom right) flag collisions, items in a wall
   and blocked doors. Use **Measure** to check a walkway. Press **P** for first-person **walk mode** in 3D (Esc leaves).
9. **Compare layouts.** In the layout menu choose **Duplicate layout**, rearrange the copy, then **Compare layouts**:
   both plans side by side with what was added, removed or moved highlighted.
10. **Export.** The **Export** menu gives a picture of the 2D plan (scale bar and numbered legend), a picture of the 3D
    view, the **item list as CSV** (sizes, positions, warnings) and the **3D model (.obj)**. Everything saves by itself;
    the header shows "Saved".

    The 3D model needs the 3D view open (Split or 3D). It downloads ONE `.zip` with the apartment and the furniture of the
    current layout as `<name>.obj`, `<name>.mtl` and the textures (the plan picture on the floor, textures of your own
    3D models). The walls have their door, window and passage openings cut out; every item is an object of its own
    (`Sofa_3`: its name and its number in the legend and the CSV), next to `Walls` and `Floor`. Units are metres, Y up.
    To open it in **Blender**: unzip the file, then *File > Import > Wavefront (.obj)* and pick the `.obj` (the defaults,
    forward -Z and up Y, are right); the `.mtl` and the pictures are found next to it. SketchUp, MeshLab and most
    other 3D programs read the same files. Warning tints, selection outlines, labels and the grid are not part of it.

Press **?** at any time for the list of keyboard shortcuts. **1 / 2 / 3** switch between 2D, split and 3D.

### Adding real sample plans (optional)

The detector is tuned and tested on generated plans; real ones make it better and are only reported, never required.
Real plans are git-ignored and live in `samples/plans/`. To add one: import it in the app, calibrate and trace the walls
by hand, then run

```sh
pnpm fixture:dump -- --project <project-id> --name <name> --tags clean,filled
```

(the project id is in the browser address, `/p/<project-id>`). That writes `samples/plans/<name>.json` (ground truth)
and `<name>.raster.png`; `pnpm bench` then scores the detector on it. The allowed tags and the details are in
[`samples/plans/README.md`](samples/plans/README.md).

## Known limitations

- **Detection is proven on generated plans, not on real ones yet.** Plans with solid dark walls work best. Walls drawn
  as outlines, with coarse hatching or in a pale fill detect poorly and may need manual tracing (the wall tool is fast,
  and the detector's mask preview shows what it saw). Use the region box and the wall-colour picker for plans with a
  legend or coloured rooms.
- One floor per project; no stairs, ceilings or roofs. Doors and windows are openings (a hole with sill and lintel);
  door leaves and window glass are not drawn in 3D. No automatic room detection, room names or areas.
- PDF import uses page 1 only (there is no page picker). Photographed plans are not perspective-corrected.
- 3D models: `.glb`, or a self-contained `.gltf` (no external files), up to 50 MB and 2 million triangles. KTX2
  textures are refused. Skinned or animated models are drawn in their rest pose, and the orientation chosen at import
  is final (import again to change it). A model whose file has gone missing is shown as a hatched box and stays movable.
- Plan images over 8000 px on the long side get a working copy of 8000 px (the original is kept); over 150 megapixels
  or 100 MB they are refused. World coordinates are limited to +-1 km.
- No JSON export or import of projects, and no product-URL import. Undo and redo cover the editing session of one
  project (history is not saved).
- Two browser tabs on the same project: the last save wins.
- The distances to the walls (while dragging, and for the one selected item) are shown in the 2D view only, not in 3D.
- Browsers: Chrome is the tested target; Firefox and Safari pass a smoke test only. The screenshot baselines of the
  tests are macOS Chromium only. Window minimum 1280 x 720.
- Everything is local and unauthenticated by design: do not expose port 5174 or 5173 beyond this machine.

## Commands

Every Node or pnpm command needs Node 24 (`nvm use`). A shell whose default Node is 20 crashes better-sqlite3 (see
Prerequisites).

| Command | Does |
|---|---|
| `pnpm install` | Installs everything; nothing compiles. |
| `pnpm dev` | Web app on <http://127.0.0.1:5173> (open this) and API server on 127.0.0.1:5174; `/api` is proxied. |
| `pnpm start` | Builds the web app, then serves web + API from one process on <http://127.0.0.1:5174>. |
| `pnpm typecheck` | `tsc` in every package (parallel) plus the root configs. |
| `pnpm lint` | `biome check .`: lint, format check and the import-boundary rules. |
| `pnpm format` | `biome check --write .` fixes formatting and safe lint issues. |
| `pnpm test` | All Vitest projects (domain, detection, shared, server, web). |
| `pnpm test --project domain` | One Vitest project. Write the flag **without** a `--` separator. |
| `pnpm test:watch` | Vitest in watch mode. |
| `FC_RUNS=1000 pnpm test` | Property tests with 1000 cases instead of 100. |
| `pnpm bench` | Detection accuracy and timing gates on the generated plans (hard gates) and a report on harder styles. |
| `pnpm e2e:install` | `playwright install chromium` (once). Add `webkit firefox` for the smoke project: `pnpm exec playwright install webkit firefox` from `e2e/`. |
| `pnpm e2e` | Builds the web app and runs the Chromium end-to-end specs, including the full Must-only journey (`m10-journey`). |
| `pnpm e2e -- specs/m10-journey.spec.ts` | One spec (the `--` is optional). |
| `pnpm e2e:smoke` | The `@smoke` spec on WebKit and Firefox. |
| `pnpm e2e:perf` | The `@perf` specs (frame times of the 200-item scene, memory, load and detection time) in a visible Chrome window on a real GPU. |
| `pnpm verify` | typecheck, lint, test, bench and e2e in one go: the gate before handing in a change. |
| `pnpm synth:dump` | Writes generated detection test plans (see `samples/plans/README.md`). |
| `pnpm fixture:dump -- --project <id> --name <name> --tags clean` | Turns a traced project into a detection ground-truth fixture. |

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `HVM_PORT` | `5174` | API server port, always bound to `127.0.0.1` (Vite proxies to it; `vite --port N` moves the web port) |
| `HVM_DATA_DIR` | `<repo>/data` | Data directory |
| `HVM_SERVE_WEB` | unset | `1` makes the server also serve `apps/web/dist` (used by `pnpm start` and the e2e run) |
| `HVM_LOG_LEVEL` | `info` | pino log level |
| `HVM_E2E_PORT` | `5199` | Port of the server the e2e run starts (parallel runs need different ones) |
| `HVM_BENCH_TIME_FACTOR` | `1` | Multiplies the detection bench time budget on a slower machine |
| `HVM_SHOTS_DIR` | unset | A folder: the e2e journey writes screenshots of every step there for a visual review |

## For developers

```
packages/domain      pure TypeScript: model, geometry, ops, arrangement, calibration, items, GLB maths, exports
packages/detection   pure TypeScript image pipeline, synthetic plan generator, metrics (+ Node-only tools/)
packages/shared      client-server contract: zod schemas, DTOs, routes, file sniffing
apps/server          Fastify + SQLite + the file store
apps/web             React UI, 2D editor (Canvas2D), 3D view (react-three-fiber), workers
e2e                  Playwright specs and fixtures (@hvm/e2e)
docs/                brief, product plan, architecture, agent protocol, hand-off notes and reviews
```

Packages ship TypeScript source (`exports` point at `src/`): there is no build step for libraries. Import boundaries are
enforced by pnpm strictness, per-package `lib`/`types` and Biome `noRestrictedImports`. Read
[docs/01-plan.md](docs/01-plan.md) for what the product does and [docs/02-architecture.md](docs/02-architecture.md) for how;
[docs/handoffs/](docs/handoffs/) has one note per work package with its known issues.
