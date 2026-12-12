# Home Viz Maker — Architecture & Tech Stack

Status: **v3 — signed off.** v2 revised after review r1; v3 applies review r2's C1–C4 and its notes
(`reviews/02-arch-review-r1.md`, `reviews/02-arch-review-r2.md`; changes in `reviews/02-arch-changes-r1.md`).
User decisions: **Node 24 LTS** and **no real sample plans for now** (R-67 soft, R-68 Should).
Inputs: `00-brief.md` (fixed decisions), `01-plan.md` v3 (signed off), `reviews/*`.
This document defines *how* the product is built: packages, contracts, data, tests and the work split for
parallel implementation agents. Requirement IDs (R-xx, N-xx) and section references (§x) refer to `01-plan.md`
unless prefixed with "A§" (this document).

**Reading guide for implementers.** A§4–A§6 are the contracts: copy them verbatim into code in WP-00. A§11
tells you which directories you own. If this document and the plan disagree, the plan wins on *behaviour*
and this document wins on *structure*; raise the conflict in your hand-off note.

---

## 0. Decisions at a glance

| Topic | Decision | Why (one line) |
|---|---|---|
| Repo | pnpm workspace: `packages/{domain,detection,shared}`, `apps/{server,web}`, `e2e/` | Pure logic isolated from DOM/Node; each package testable alone. |
| Packages ship TS source | `exports: "./src/index.ts"`, no build step for libraries | Vite, Vitest and tsx all consume TS directly (verified); no stale `dist`. |
| Document storage | **One JSON document per project** (`projects.doc`) + normalized tables for files, library, model assets, detection runs, settings | Matches one-history-per-project; atomic autosave; doc migrations are pure TS. |
| Autosave | Whole-document `PUT` with `baseRev`, single-flight, debounced 300 ms / max-wait 1 s | Simplest correct scheme on localhost; last write wins per §7. |
| Undo/redo | Immer `produceWithPatches`; one step = patches + inverse patches; ops are pure domain mutators | Any op (recalibration, Accept, cascades) is undoable with no hand-written inverses. |
| State | One zustand vanilla store (slices) shared by 2D, 3D, panels | Read outside React (renderers, r3f frame loop) and inside via hooks. |
| Live sync / gestures | Gesture = `{op, preview}`; both views render `gesture.preview ?? doc` | One store update drives both views; commit = same op through history (R-05e, R-54). |
| 2D rendering | **Canvas2D, hand-written immediate-mode renderer**, two stacked canvases; raster as one bitmap + overview (tiles only if spike S1 requires) | Fastest at 200 items, trivial multi-instance and PNG export, hit-testing in pure geometry. |
| 3D | r3f + drei (selected components); merged wall mesh; instanced procedural parts; picking by item OBB | Few draw calls, deterministic picking, no BVH dependency. |
| Detection | Pure TS on typed arrays, EDT-based morphology; Worker fetches and decodes the raster itself | Runs identically in Node tests and the browser; no main-thread pixel reads. |
| Cancel/timeout of detection | `worker.terminate()` + respawn | Sync CPU pipeline cannot poll messages; terminate is instant and robust. |
| Runtime | **Node 24 LTS** (`.nvmrc` 24, `engines >=24`), pnpm 10 | User decision; Node 20 is EOL. All pins verified on 24.18.0. |
| Server | Fastify 5 + better-sqlite3 13 (sync, N-API prebuilt) + zod; run with `tsx` (no server build) | Small, fast, testable with `inject`; no native compile. |
| Lint/format | **Biome 2** (one tool) | One config, fast, import restrictions verified to work for our boundaries. |
| Data validity | Finite numbers, `MIN_WALL_LENGTH_CM`, `WORLD_EXTENT_CM`; dev/test builds validate the doc after every op; autosave error taxonomy | An invalid document can never silently block autosave (A§7.4). |
| Tests | Vitest 5 projects, fast-check, Fastify inject, Testing Library, Playwright; detection bench CLI with normative metrics | Every pure module unit/property-tested; each milestone has named E2E gates. |
| Work split | WP-00 creates contracts **and all seams** (registries pre-filled, placeholders); pure domain logic is built in Phase 1–2 packages before the UI packages that use it | No file is written by two parallel packages (A§11). |

---

## 1. Tech stack (exact pins)

**Runtime: Node 24 LTS** (user decision). All versions below were **installed and smoke-tested together on
Node 24.18.0 + pnpm 10.26.1 (macOS arm64)**: `pnpm install`, a Fastify + multipart + static + better-sqlite3
(JSON1) server under `tsx`, Vitest 5 with fast-check, immer patches and a jsdom component test, Vitest `projects`
over workspace TS-source packages, `tsc` over an r3f + drei + pdf.js + module-worker app, `vite build`, and the
Biome rules of A§3.2.

Pin exact versions in `package.json` (no `^`). Bumps happen deliberately, one library at a time, with
`pnpm verify`.

### 1.1 Runtime dependencies

| Package | Version | Where | Justification |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | web | Fixed by brief; r3f 9.8 peer-requires `>=19 <19.4` — **never bump React alone**. |
| `three` | 0.187.0 | web | Fixed by brief; ships GLTFLoader, DRACOLoader, meshopt decoder locally. |
| `@react-three/fiber` | 9.8.2 | web | Fixed by brief; React 19 renderer for three. |
| `@react-three/drei` | 10.7.9 | web | OrbitControls, PointerLockControls, Grid, Line; only an allow-list of components (A§3.3). |
| `zustand` | 5.1.0 | web | Tiny store usable outside React (renderers) with selector subscriptions. |
| `immer` | 11.2.14 | web (+ domain tests) | Structural sharing + patches = undo/redo and cheap identity-based memoization. |
| `pdfjs-dist` | 5.7.284 | web | Fixed by brief; page-1 rasterization in the **browser only** (see note below). |
| `lucide-react` | 1.91.0 | web | Icons as inline SVG in the bundle (no icon font, no CDN). |
| `fastify` | 5.12.9 | server | Fixed by brief. |
| `@fastify/multipart` | 10.1.10 | server | Streaming uploads with per-file size limits. |
| `@fastify/static` | 11.0.0 | server | Serves the built web app in `pnpm start` mode (needs Node ≥ 22; fine on 24). |
| `better-sqlite3` | **13.2.0** | server | Fixed by brief. 13.x is an **N-API** build that ships prebuilt binaries *inside the npm package* (`prebuilds/darwin-arm64.node`, …): no compiler (this machine's C++ toolchain is broken), and the same binary loads on Node 22 and 24 (verified). It ships `binding.gyp`, so pnpm lists it as an ignored build; this is expected — **never approve it**. **On Node 20 loading it segfaults** (exit 139, not catchable), hence the Node guard of A§1.4. Bundles SQLite 3.54.1 with JSON1. |
| `zod` | 4.6.7 | shared, server, detection (bench) | Request/doc validation; schemas shared by client and server. |

**pdf.js and Node.** `pdfjs-dist/build/pdf.mjs` **fails to import on Node 24** (`DOMMatrix is not defined`); the
legacy build (`pdfjs-dist/legacy/build/pdf.mjs`) loads. Rule: Vitest tests never import `pdfjs-dist`; the
`PasswordException` → message mapping is tested with fake error objects matched by `name`. If a Node test ever
needs pdf.js, it imports the legacy build.

### 1.2 Dev dependencies

| Package | Version | Justification |
|---|---|---|
| `typescript` | 5.9.3 | Stable and universally supported by type packages; 6.x/7.x add migration risk for no benefit here. |
| `vite` | 8.4.2 | Dev server, proxy, module workers, `?url`, `import.meta.glob`, build. Keep plugins to `@vitejs/plugin-react` only (Vite 8/Rolldown is the youngest major in the set). |
| `@vitejs/plugin-react` | 6.3.1 | React fast refresh; peer `vite ^8`. |
| `vitest` | **5.1.2** | Test runner (`projects` mode); peer `vite ^8`; Node `^24`. |
| `jsdom` | **31.2.0** | DOM for component tests (needs Node ≥ 24.15; `.nvmrc` 24 resolves to 24.18). |
| `@testing-library/react` | 16.3.3 | Component tests. |
| `@testing-library/dom` | 10.4.2 | Peer of the above. |
| `@testing-library/user-event` | 14.6.15 | Realistic typing/keyboard in component tests. |
| `fast-check` | 4.11.0 | Property-based tests for geometry, snapping, collisions, rescale, builders, op sequences. |
| `@playwright/test` | 1.66.0 | E2E; Chromium is the Must target, WebKit/Firefox smoke. |
| `@biomejs/biome` | 2.6.10 | Lint + format + import restrictions. |
| `tsx` | 4.23.15 | Runs the server and Node CLIs from TS source (watch mode in dev). |
| `@types/node` | 24.19.5 | Matches the runtime. |
| `@types/react` / `@types/react-dom` | 19.3.3 / 19.3.0 | Types. |
| `@types/three` | 0.187.0 | Matches `three`. |
| `@types/better-sqlite3` | 9.6.0 | better-sqlite3 13 ships no types; 9.6 typechecks our usage (verified). |
| `pngjs` + `@types/pngjs` | 7.0.0 / 6.0.5 | Read/write PNG fixtures in Node (bench, synthetic dump). Pure JS. |
| `jpeg-js` | 0.4.4 | JPEG q=60 round-trip for noisy synthetic plans. Pure JS. |
| `@gltf-transform/core`, `/extensions`, `/functions` | 4.5.1 | Generates the GLB test set (Draco/meshopt variants) once; dev-only script. |
| `draco3dgltf` / `meshoptimizer` | 1.5.9 / 1.3.0 | Encoders for the above script only. |

Not bumped on purpose: TypeScript (5.9 over 6/7), React (r3f cap), Fastify plugins beyond the above.

### 1.3 Deliberately not used

React Router (2 routes → 40-line router), TanStack Query (one document load + a few lists), a UI kit (native
`<dialog>` + CSS Modules), web fonts (the UI uses the **system font stack**, so R-04's "fonts" item holds by
construction — never add a font link), Konva/Pixi (A§7.6), `three-mesh-bvh` (OBB picking suffices),
`sharp`/`image-size`/`file-type` (thumbnails are made in the browser; header sniffing is ~150 lines in `shared`),
`node:sqlite` (the brief fixes better-sqlite3), `concurrently` (`pnpm --parallel`), an ORM (5 tables),
ESLint+Prettier (Biome), XState (tools are small discriminated-union state machines), `uuid`
(`crypto.randomUUID()` exists in Node and browsers).

### 1.4 pnpm and Node settings

- `.nvmrc`: `24`. Root `package.json`: `"packageManager": "pnpm@10.26.1"`, `"engines": {"node": ">=24"}`.
  `pnpm-workspace.yaml`: `onlyBuiltDependencies: [esbuild]` and **`ignoredBuiltDependencies: [better-sqlite3]`**
  (better-sqlite3 ships `binding.gyp`, so pnpm lists it as an ignored build; this is expected; never approve it —
  the prebuilt N-API binary in the package is what loads). N-06's "allow-list native builds" is satisfied.
- **The nvm default on this machine is Node 20 and is not changed.** Agents' shells keep no state between calls, so
  every agent command runs as `source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && <cmd>` (A§9.8).
- `engine-strict` stays off: jsdom 31.2.0 declares `^24.15.0`, so it would refuse otherwise-working 24.x releases
  below 24.15; the runtime guard below is the real protection.
- **Node guard (C1).** Loading better-sqlite3 on Node 20 is a SIGSEGV, not an exception, so the check must run
  **before** the module is evaluated:
  - `apps/server/src/nodeGuard.ts` — dependency-free; on import checks `process.versions.node` major ≥ 24, else
    prints `Node 24 required (found vX). Run "source ~/.nvm/nvm.sh && nvm use" in the repo root.` and
    `process.exit(1)`.
  - `apps/server/src/main.ts` and `apps/server/scripts/dump-fixture.ts` import it **first**, then load the app with
    a dynamic `await import('./app.js')` (so no static import can evaluate better-sqlite3 earlier).
  - Root `vitest.config.ts` starts with the same 3-line check and **throws** the same text, so `pnpm test` fails
    fast instead of "Worker exited unexpectedly with signal SIGSEGV".
  - For other load errors (corrupt install, wrong arch) the existing `try/catch` still prints
    `better-sqlite3 failed to load (<message>). Run "nvm use 24" and "pnpm install" in the repo root.` and exits 1.
- `.gitignore`: `node_modules`, `dist`, `data/`, `samples/plans/*` (but **not** `samples/plans/README.md`),
  `apps/web/public/vendor/`, `test-results/`, `playwright-report/`, `packages/detection/bench-results/`,
  `packages/detection/fixtures/synthetic/`.

---

## 2. Repository layout

```
home-viz-maker/
├─ package.json                 root scripts (A§10), pnpm config
├─ pnpm-workspace.yaml          packages: [packages/*, apps/*, e2e]
├─ tsconfig.base.json           shared strict compiler options
├─ biome.json                   lint/format + import boundaries
├─ vitest.config.ts             test.projects = per-package configs
├─ playwright.config.ts
├─ .nvmrc  .gitignore
├─ data/                        runtime data dir (git-ignored, R-03)
├─ samples/plans/               user-supplied real plans + ground truth (git-ignored except README.md, R-67)
├─ docs/
├─ packages/
│  ├─ domain/                   pure TS: model, geometry contract, ops, arrange, calibration, items, glb math, lineage, csv
│  │  ├─ src/{model,units,geom,walls,calibration,items,arrange,ops,glb,layouts,export,walk,detection,testing}/
│  │  └─ test/                  *.test.ts, *.prop.test.ts
│  ├─ detection/                pure TS image pipeline + synthetic generator + metrics
│  │  ├─ src/{image,morph,stages,synth,bench}/  pipeline.ts additive.ts types.ts
│  │  ├─ tools/                 Node-only CLIs: bench.ts, synth-dump.ts, png-io.ts, jpeg.ts
│  │  └─ test/
│  └─ shared/                   API contract: zod schemas, DTOs, routes, error codes, file sniffing
│     └─ src/{schemas,api,files}/
├─ apps/
│  ├─ server/                   Fastify + SQLite + file store
│  │  ├─ src/{db,repos,routes,storage}/ app.ts main.ts config.ts errors.ts gc.ts
│  │  ├─ scripts/dump-fixture.ts
│  │  └─ test/
│  └─ web/                      React UI, 2D editor, 3D view, workers
│     ├─ index.html  vite.config.ts  scripts/copy-vendor.mjs
│     ├─ public/vendor/         generated: pdfjs cmaps/fonts/wasm, draco decoder (git-ignored)
│     └─ src/  (A§7.0)
└─ e2e/                         Playwright specs, fixtures, fixture generators (own package.json: "@hvm/e2e")
   ├─ specs/  fixtures/files/  fixtures/make-*.ts  support/
```

**Why this split (and the one adjustment).** The suggested split is kept. `packages/shared` is kept but scoped to
the **client–server contract only** (zod schemas, DTOs, route paths, error codes) plus **file-format sniffing**,
which both sides need (magic bytes, image header dimensions/EXIF orientation, GLB/glTF structural checks). Domain
types are *not* defined in `shared`: they live in `domain` as hand-written interfaces, and `shared` asserts at
compile time that its zod schemas infer exactly those types. That keeps `domain` dependency-free and readable.
`e2e/` is its own workspace package so Playwright and fixture-generation deps do not leak into the app.

---

## 3. Module boundaries and dependency rules

### 3.1 Allowed imports

```
            ┌──────────── apps/web ────────────┐      apps/server
            │  (React, three, r3f, pdf.js)      │      (Fastify, SQLite, fs)
            └──┬───────────┬──────────────┬─────┘        │      │
               │           │              │              │      │
               ▼           ▼              ▼              ▼      │
       packages/detection  packages/shared ◄─────────────┘      │
               │           │  (zod)                             │
               ▼           ▼                                    ▼
             packages/domain  (no deps) ◄───────────────────────┘
```

| Package | May import | Must not import |
|---|---|---|
| `domain` | nothing (std lib only, ES2023, no DOM, no Node) | anything else |
| `detection` (`src/`) | `domain` | DOM, Node, zod*; `tools/` and `src/bench` may use Node / zod / pngjs / jpeg-js |
| `shared` | `domain` (types), `zod` | DOM, Node |
| `apps/server/src` | `domain`, `shared`, Node, Fastify, SQLite | `detection`, `apps/web` |
| `apps/server/scripts` | the above + `@hvm/detection/bench` (devDependency; dump script) | `apps/web` |
| `apps/web` | `domain`, `detection` (pipeline inside the worker; **plus** the pure `filterAgainstExisting` on the main thread at Accept, A§7.10), `shared`, browser libs | Node built-ins, `detection/tools`, `detection/synth` |
| `e2e` | `domain` (fixtures), `shared` (types), `@hvm/detection/synth` (fixture generation), Playwright | app internals |

\* `detection/src/bench` imports zod for ground-truth validation; it is exported only via the
`@hvm/detection/bench` subpath and never bundled into the web worker.

Detection *data* types used outside the pipeline (`DetectionParams`, `DetectionOutcome`, `StageName`, `Rgb`,
`RectPx`) are defined **once, in `@hvm/domain`** (`src/detection/types.ts`) and re-exported by `@hvm/detection`;
`shared` and `apps/web` import them from `domain`. No duplicate declarations, no equality shims.

### 3.2 Enforcement (three layers, all automatic)

1. **pnpm strictness.** A package can only resolve what its `package.json` declares. `domain` has no
   `dependencies`.
2. **TypeScript `lib`/`types`.** `domain`, `detection/src` and `shared`: `"lib": ["ES2023"], "types": []`, so any
   `document`, `window`, `Buffer` or `fs` usage fails `pnpm typecheck`.
3. **Biome `noRestrictedImports`** overrides (verified to work with Biome 2.6):

```jsonc
// biome.json (excerpt)
{
  "linter": { "enabled": true, "rules": { "preset": "recommended" } },
  "overrides": [
    { "includes": ["packages/domain/**", "packages/detection/src/**", "packages/shared/**"],
      "linter": { "rules": { "style": { "noRestrictedImports": { "level": "error", "options": {
        "paths": { "three": "pure package", "react": "pure package", "fastify": "pure package" },
        "patterns": [{ "group": ["node:*", "@react-three/*", "apps/*", "@hvm/web", "@hvm/server"],
                       "message": "pure packages must not depend on runtimes or apps" }] } } } } } },
    { "includes": ["apps/web/**"],
      "linter": { "rules": { "style": { "noRestrictedImports": { "level": "error", "options": {
        "paths": {
          "@react-three/drei": { "importNames": ["Environment", "useGLTF", "Text", "Text3D", "Stage",
            "useFont", "useTexture", "Gltf", "Cloud", "Clouds", "Sky"],
            "message": "R-04: these load assets from a CDN by default" },
          "@hvm/detection/synth": "generator is Node/test-only",
          "@hvm/detection/bench": "bench is Node-only" } } } } } } },
    { "includes": ["apps/server/src/**"],
      "linter": { "rules": { "style": { "noRestrictedImports": { "level": "error", "options": {
        "patterns": [{ "group": ["@hvm/detection", "@hvm/detection/*"],
                       "message": "only apps/server/scripts may use detection (dump script)" }] } } } } } }
  ]
}
```

### 3.3 drei allow-list

Allowed: `OrbitControls`, `PointerLockControls`, `Grid`, `Line`, `Bounds` (optional), `GizmoHelper` +
`GizmoViewport` (optional), `Html` (optional, for 3D labels Should). Anything else needs a one-line note in the PR
confirming it makes no network request. Text in 3D (Should) uses `Html`, not troika `Text`.

### 3.4 Package entry points

| Import specifier | File | Notes |
|---|---|---|
| `@hvm/domain` | `packages/domain/src/index.ts` | Barrel re-exporting every module folder's `index.ts`. |
| `@hvm/domain/testing` | `packages/domain/src/testing/index.ts` | Fixture document builders shared by tests, the 3D dev page and e2e. |
| `@hvm/detection` | `packages/detection/src/index.ts` | `runDetection`, stage functions, types. Worker-safe. |
| `@hvm/detection/synth` | `packages/detection/src/synth/index.ts` | Pure generator (no JPEG; see A§5.5). |
| `@hvm/detection/bench` | `packages/detection/src/bench/index.ts` | Ground truth schema + metrics (pure, uses zod). |
| `@hvm/shared` | `packages/shared/src/index.ts` | Schemas, DTOs, routes, errors, sniffing. |

Barrels are created **complete** by WP-00 (one `export *` line per planned module, pointing at stubs), so later
packages never edit them.

---

## 4. `packages/domain` — public API

Conventions for every domain function:
- Pure and deterministic. **Ids and timestamps are arguments**, never generated inside (callers use
  `crypto.randomUUID()` and `new Date().toISOString()`). This makes ops replayable for gesture preview + commit.
- "Ops" (`src/ops/*`) **mutate the `ProjectDoc` passed in** and return a report. The web store calls them inside
  immer (`produceWithPatches`); tests call them on `structuredClone(doc)` or via immer.
- Invalid requests throw `DomainError(code, message)`; UI validation prevents them on the happy path.
  Codes (closed list, `src/model/errors.ts`, created by WP-00): `DEGENERATE_WALL`, `NO_ROOM`, `OUT_OF_WORLD`,
  `LAST_LAYOUT`, `NOT_FOUND`, `INVALID_ARGUMENT`, `DOC_TOO_NEW`.
- Units: cm and degrees in the model; metres only at the 3D boundary (`toThree*` helpers).
- **Every number an op writes is finite**, every world coordinate lies within `±WORLD_EXTENT_CM`, and no wall is
  shorter than `MIN_WALL_LENGTH_CM` (A§4.5). Ops either skip/delete such data and report it, or throw.
- **Mutate leaves, never reassign collections**: `doc.walls[id].a = …`, `delete doc.placements[id]`; never
  `doc.placements = {…}`. A reassignment yields one coarse patch, bloats history and defeats
  `affectedLayoutIds` (A§7.2).
- **Reports contain ids and primitives only** (immer revokes draft proxies after `produce`).
- **No full `computeWallGeometry` on drafts.** Ops that need clear spans call `clearSpanOf(walls, wallId)`
  (A§4.4), which reads only the touched wall and its joined neighbours; full geometry is for committed or
  preview documents.

### 4.1 Document model (`src/model/types.ts`)

```ts
export type Id = string;                     // UUID v4
export type IsoDateTime = string;            // new Date().toISOString()
export type HexColor = string;               // '#rrggbb', lower-case
export interface Vec2 { x: number; y: number }
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w (three.js order)

export const DOC_SCHEMA_VERSION = 1 as const;

/** The undoable, autosaved per-project document (R-05a). One JSON blob in SQLite. */
export interface ProjectDoc {
  schemaVersion: typeof DOC_SCHEMA_VERSION;
  settings: ProjectSettings;
  calibration: Calibration | null;          // null ⇒ gating per R-14
  walls: Record<Id, Wall>;
  openings: Record<Id, Opening>;
  layouts: Record<Id, Layout>;              // always ≥ 1
  placements: Record<Id, Placement>;        // all layouts, flat; filter by layoutId
}

export interface ProjectSettings {
  defaultWallHeightCm: number;      // 260 — new walls only (R-22)
  defaultWallThicknessCm: number;   // 12 — first detection Accept sets the median
  dominantAngleDeg: number;         // 0, in [0, 90) — first detection Accept sets it
  firstDetectionAccepted: boolean;  // false — guards "first Accept only" (§4.7)
  floorColor: HexColor;             // '#d8d2c8'
  floorShowsPlan: boolean;          // true — R-53 toggle: plan texture on the 3D floor vs solid floorColor
  planOpacitySetup: number;         // 1.0
  planOpacityFurnish: number;       // 0.5
  shadows: boolean;                 // true
  cutaway: boolean;                 // false
}

export interface Calibration {
  p1: Vec2;            // working-raster px (continuous, §2)
  p2: Vec2;
  lengthCm: number;    // > 0
}                       // cmPerPx is derived: cmPerPx(cal)

export type WallSource = 'auto' | 'manual';
export interface Wall {
  id: Id;
  a: Vec2;                       // world cm, centre-line start
  b: Vec2;                       // world cm, centre-line end
  thicknessCm: number;           // [2, 100]
  heightCm: number;              // [50, 500]
  source: WallSource;            // provenance only
  confidence: number | null;     // detection confidence, provenance only
  detectionRunId: Id | null;
}

export type OpeningType = 'door' | 'window' | 'passage';
export interface Opening {
  id: Id;
  wallId: Id;
  type: OpeningType;
  status: 'suggested' | 'confirmed';
  offsetCm: number;              // distance from wall.a to the opening centre along the centre-line
  widthCm: number;
  heightCm: number;              // door 205, window 120, passage 205
  sillCm: number;                // door/passage 0, window 90
  hinge: 'start' | 'end';        // §2.1c
  swing: 'left' | 'right';       // §2.1c (left normal = (d.y, −d.x))
  guessedType: 'door' | 'window' | null;   // R-21 Should hint
}

export interface Layout { id: Id; name: string; sortOrder: number; createdAt: IsoDateTime }

export type ItemKind = 'catalog' | 'box' | 'model';
export type CatalogType =
  | 'double-bed' | 'single-bed' | 'sofa' | 'armchair'
  | 'wardrobe' | 'chest-of-drawers' | 'bookshelf' | 'tv-stand'
  | 'dining-table' | 'chair' | 'desk'
  | 'fridge' | 'kitchen-cabinet' | 'washing-machine'
  | 'bathtub' | 'toilet' | 'wash-basin' | 'rug' | 'plant';

/** Everything that defines an item, shared by placements and library items (snapshot semantics, R-34). */
export interface ItemSpec {
  name: string;                  // 1–80 chars
  kind: ItemKind;
  catalogType: CatalogType | null;   // non-null iff kind === 'catalog'
  modelAssetId: Id | null;           // non-null iff kind === 'model'
  widthCm: number;               // W [10, 2000] along local x
  depthCm: number;               // D [10, 2000] along local y (front = +y)
  heightCm: number;              // H [1, 500]
  elevationCm: number;           // [0, 300]
  color: HexColor;
  collides: boolean;             // false ⇒ excluded from all warnings (R-32)
  notes: string;
}

export interface Placement extends ItemSpec {
  id: Id;
  layoutId: Id;
  lineageId: Id;                 // R-60
  libraryItemId: Id | null;      // provenance only
  xCm: number;                   // footprint centre, world cm
  yCm: number;
  rotationDeg: number;           // [0, 360), clockwise on screen (§2)
  lockProportions: boolean;      // default: kind === 'model'
  locked: boolean;               // R-40
  sortIndex: number;             // draw order; CSV/legend '#' order
}

/* ---- Global, server-owned entities (outside history) ---- */
export interface LibraryItem extends ItemSpec {
  id: Id; createdAt: IsoDateTime; updatedAt: IsoDateTime;
}
export interface ModelAsset {
  id: Id;
  originalName: string;
  format: 'glb' | 'gltf';
  sizeBytes: number;
  sha256: string;
  orientation: Quat;                       // one of ORIENTATIONS (A§4.8)
  orientedBBoxM: { min: Vec3; max: Vec3 }; // after orientation, before normalization
  triangleCount: number;
  createdAt: IsoDateTime;
}

/* ---- View state: persisted, never in history (R-05c) ---- */
export interface Camera2D { cx: number; cy: number; zoom: number }  // centre in working-raster px; zoom = CSS px per raster px
export interface Camera3D { position: Vec3; target: Vec3 }          // metres, three.js frame
export interface ViewState {
  step: 'setup' | 'furnish';
  viewMode: '2d' | 'split' | '3d';
  activeLayoutId: Id | null;
  camera2D: Camera2D | null;     // null ⇒ fit on open
  camera3D: Camera3D | null;     // null ⇒ isometric preset
  planHidden: boolean;           // R-26 hide toggle
}
export interface AppSettings { snapping: boolean; grid: boolean; splitRatio: number }
```

Notes:
- The 2D camera is stored in **raster px**, so it survives (re)calibration unchanged. Before calibration,
  world = raster px (scale 1) for display only; nothing geometric is persisted then (R-14).
- Project `name` is a column, not part of the doc (renaming happens on Home, outside history).
- `src/model/defaults.ts`:
  `createDefaultDoc(args: { layoutId: Id; layoutName?: string; createdAt: IsoDateTime }): ProjectDoc`,
  `DEFAULT_SETTINGS`, `DEFAULT_VIEW_STATE`, `DEFAULT_APP_SETTINGS`, `OPENING_DEFAULTS`
  (door 80×205 sill 0; window 120×120 sill 90; passage 90×205 sill 0).
- `src/model/migrate.ts`: `migrateDoc(raw: unknown): ProjectDoc` (throws `DomainError('DOC_TOO_NEW')` for
  versions above current). v1 is the identity; later versions add a step function each.
- `src/model/limits.ts`: every numeric range above as constants (`WALL_THICKNESS_RANGE = [2, 100]`, …), plus
  `WORLD_EXTENT_CM = 100_000` (§7: every world x/y in `[−WORLD_EXTENT_CM, WORLD_EXTENT_CM]`) and
  `MIN_WALL_LENGTH_CM = 1` (numerical floor; tools may enforce a larger UX minimum, e.g. 5 cm). Inspector
  validation and zod schemas both import these.
- `src/detection/types.ts`: the detection data types shared across packages (A§3.1): `Rgb`, `RectPx`,
  `DetectionParams`, `DetectionOutcome`, `StageName` (definitions in A§5.1–5.2).

### 4.2 Units (`src/units`)

```ts
export function parseLengthCm(input: string): number | null; // '160' | '160cm' | '1.6m' | '1,6 m' → 160; else null
export function formatCm(v: number, decimals?: 0 | 1): string; // '160' | '160.4'
export function formatM(v: number): string;                    // '1.60 m'
```

### 4.3 Geometry primitives (`src/geom`)

`vec.ts` (add, sub, scale, dot, cross, len, norm, perpLeft = (d.y, −d.x), rotateDeg, lerp, approxEq),
`segment.ts` (closest point, distance, intersection, projection parameter), `line.ts` (infinite-line
intersection with parallel detection), `polygon.ts` (signed area, centroid, point-in-polygon, convex clip by
half-plane/slab, convex SAT overlap depth), `obb.ts` (rotated rectangles, OBB–OBB SAT penetration depth,
ray–OBB in 3D for picking), `aabb.ts`, `triangulate.ts` (ear clipping; fallback for non-convex blocker halves).
No spatial index in v1: collision checks are brute force with AABB rejection (≈ 600 blockers + 200 items ≪ 1 ms
per dragged item); a uniform grid is added only if the 4 ms test (A§9.2) fails.

Rotation convention (used everywhere): `world = R(θ)·local + position` with
`R(θ) = [[cos θ, −sin θ], [sin θ, cos θ]]`. In y-down plan coordinates this is **clockwise on screen** (§2).
Check: local front (0, 1) at θ = 90° → (−1, 0), i.e. facing left.

### 4.4 Wall geometry contract (`src/walls`) — the §2.1 shared function

This is the single source of wall shape for 2D fill, 3D extrusion, detection overlay, snapping, collisions,
distance rays, walk collision and export (§2.1b). **Nothing else derives faces.**

```ts
// src/walls/constants.ts
export const JOIN_TOLERANCE_CM = 0.5;        // §2.1a
export const COLLINEAR_EPS_DEG = 1;          // butt-cap fallback
export const ACUTE_LIMIT_DEG = 15;           // mitre limit applies below this
export const MITRE_LIMIT_FACTOR = 3;         // ≤ 3 × thickness from the node
export const MIN_OPENING_GAP_CM = 5;         // R-24
export const MIN_OPENING_WIDTH_CM = 30;      // R-25

// src/walls/topology.ts
export type WallEnd = 'a' | 'b';
export interface EndRef { wallId: Id; end: WallEnd }
export type EndJoin =
  | { kind: 'free' }
  | { kind: 'node'; nodeId: string }                          // L/X: ≥ 2 endpoints coincide (≤ 0.5 cm)
  | { kind: 'tee'; hostWallId: Id; sOnHostCm: number;          // endpoint on host centre-line interior (≤ 0.5 cm)
      approach: 'left' | 'right' };                           // which side of the host the wall comes from
export interface WallNode { id: string; point: Vec2; members: EndRef[] }  // members.length ≥ 2;
                                     // point = coordinates of the first member (members sorted by wallId, then end)
export interface WallTopology {
  nodes: Record<string, WallNode>;
  ends: Record<Id, { a: EndJoin; b: EndJoin }>;
  teesOnHost: Record<Id, EndRef[]>;          // host wallId → attached endpoints
}
export function buildTopology(walls: Record<Id, Wall>): WallTopology;

// src/walls/geometry.ts
export interface FaceSegment {
  wallId: Id;
  kind: 'left' | 'right' | 'capA' | 'capB';  // caps only at free ends (join caps are internal, not faces)
  p: Vec2; q: Vec2;                           // world cm
  normal: Vec2;                               // unit, pointing out of the solid
  zMinCm: number; zMaxCm: number;             // vertical extent of material along this segment
  openingId: Id | null;                       // non-null on sub-segments running along a confirmed opening
}
export interface Blocker {                    // convex prism: collisions (R-47), walk mode (R-57)
  wallId: Id;
  polygon: Vec2[];                            // convex, positive signed area in plan coords
  zMinCm: number; zMaxCm: number;
  openingId: Id | null;                       // sill/lintel prisms of an opening
}
export interface OpeningCut {
  openingId: Id;
  status: 'suggested' | 'confirmed';
  type: OpeningType;
  s0Cm: number; s1Cm: number;                 // clamped centre-line interval measured from wall.a
  quad: [Vec2, Vec2, Vec2, Vec2];             // left(s0), left(s1), right(s1), right(s0) — full thickness
  sillCm: number; topCm: number;              // topCm = min(sill + height, wall height)
}
export interface WallSolid {
  wallId: Id;
  lengthCm: number;
  dir: Vec2;                                  // unit a→b
  leftNormal: Vec2;                           // (dir.y, −dir.x): visual left on screen
  outline: Vec2[];                            // full plan polygon with caps; openings ignored
  pieces: Vec2[][];                           // outline minus CONFIRMED opening quads, ordered a→b
  cuts: OpeningCut[];                         // confirmed + suggested, sorted by s0
  faces: FaceSegment[];
  blockers: Blocker[];
  clearStartCm: number;                       // largest joined/hosting half-thickness at a (0 if free)
  clearEndCm: number;                         // lengthCm − (same at b)
  clearLengthCm: number;                      // clearEnd − clearStart (≥ 0)
  degenerate: boolean;                        // caps consume the band (very short wall): pieces = blockers = faces = []
}
export interface WallGeometry {
  topology: WallTopology;
  solids: Record<Id, WallSolid>;
  faces: FaceSegment[];                       // all solids, flattened
  blockers: Blocker[];
  bounds: { min: Vec2; max: Vec2 } | null;    // of all outlines
}

/** THE shared function. O(n²) joins are fine for ≤ 500 walls (< 2 ms). */
export function computeWallGeometry(
  walls: Record<Id, Wall>,
  openings: Record<Id, Opening>,
): WallGeometry;

/** Memoized in a WeakMap keyed by (walls, openings) identity, so the document, a gesture preview and the
 *  detection proposal each keep their own entry. Use this in UI code. */
export function wallGeometryCached(walls: Record<Id, Wall>, openings: Record<Id, Opening>): WallGeometry;

export function clearSpan(geo: WallGeometry, wallId: Id): { startCm: number; endCm: number };
/** Local variant for ops on drafts: looks only at walls joined/hosting at this wall's ends. Same result as clearSpan. */
export function clearSpanOf(walls: Record<Id, Wall>, wallId: Id): { startCm: number; endCm: number };

// src/walls/openingFit.ts — part of the contract (owned by WP-01; used by rescale, structure ops, detection)
/** Clamp one opening into its wall's clear span keeping ≥ MIN_OPENING_GAP_CM to neighbours; null if no room. */
export function fitOpening(o: Opening, span: { startCm: number; endCm: number }, others: readonly Opening[]):
  { offsetCm: number; widthCm: number } | null;
/** R-25 on a draft: shrink openings that no longer fit; delete those that would be < MIN_OPENING_WIDTH_CM. */
export function refitOpenings(doc: ProjectDoc, wallIds?: Id[]): { shrunkOpeningIds: Id[]; deletedOpeningIds: Id[] };
export function pointOnWall(wall: Wall, sCm: number, side?: 'left' | 'right' | 'centre'): Vec2;
export function doorSwing(geo: WallGeometry, wall: Wall, opening: Opening): DoorSwing;
export interface DoorSwing {
  openingId: Id;
  hinge: Vec2;              // on the swing-side face at the hinge end of the opening
  radiusCm: number;         // = opening width
  closedDir: Vec2;          // along the wall, from hinge toward the other jamb
  openDir: Vec2;            // perpendicular, toward the swing side
  sector: Vec2[];           // quarter-disc polygon (hinge + 16 arc points) for R-48 and 2D drawing
}
```

**Algorithm (normative; mirrors §2.1b).**
1. *Topology.* Cluster endpoints with union-find at ≤ `JOIN_TOLERANCE_CM`. A cluster of ≥ 2 is a node. A
   single endpoint lying within the tolerance of another wall's centre-line *interior*
   (`s ∈ (tol, length − tol)`) is a tee. Everything else is free.
2. *Per incident wall at a node*, use the outgoing direction `u` (away from the node) and its two face lines
   `node + n·(±t/2)`, with `n = perpLeft(u)`. Sort incident walls by `atan2(u)`.
3. *Two walls*: intersect left-with-left and right-with-right face lines (inner/outer) → two corner points;
   the cap is the segment through them (no node point). Near-collinear (Δ < 1°) → square butt cap through the
   node. Acute (< 15°) → if a corner lies > 3t from the node, clamp it to 3t along the face and square off
   (adds one vertex).
   *Degenerate*: walls shorter than `MIN_WALL_LENGTH_CM` are skipped entirely (not in topology); a wall whose
   caps consume its band gets `degenerate: true` and contributes no pieces, faces or blockers.
4. *≥ 3 walls*: for each angular neighbour pair, intersect the facing faces → one corner per pair. Each wall's
   cap is the polyline `[corner with previous neighbour, node, corner with next neighbour]`. Same near-collinear
   and acute fallbacks per pair.
5. *Tee end*: intersect both face lines with the host face on the `approach` side; cap = that segment. The
   host solid is unchanged.
6. *Free end*: square cap through the endpoint.
7. *Openings*: clamp each opening's `[offset − w/2, offset + w/2]` to the clear span (A§4.5 refit runs on
   edits; computeWallGeometry clamps defensively). Confirmed cuts split the outline into `pieces`
   (the cut lies in the straight band, so pieces are produced by slab clipping); suggested cuts don't.
8. *Faces*: left/right face lines (and free-end caps) become `FaceSegment`s, split at cut boundaries. Along a
   confirmed window cut the face is emitted twice: `[0, sill]` and `[top, H]`; door/passage: `[top, H]` only
   (if `top < H`). Elsewhere `[0, H]`.
9. *Blockers*: each piece split along the centre-line into left/right halves (trapezoids, convex by construction
   given the mitre limit; any half that is not convex is ear-clipped into triangles), `[0, H]`; per confirmed cut
   the quad with `[0, sill]` (windows) and `[top, H]`.

**v1 limitation (documented, accepted):** the small exposed "steps" of a cap at collinear nodes of unequal
thickness and at acute square-offs are not `FaceSegment`s; snapping and walking ignore those few centimetres.

**Invariants (property-tested, A§9.2):** joined walls' outlines share their cap corner points exactly (≤ 1e-6 cm)
and overlap by ≤ 0.01 cm² (point sampling); `0 ≤ clearLengthCm ≤ lengthCm`; each piece has positive area;
faces' normals point outward; with no openings, `pieces = [outline]`; **every `Blocker.polygon` is convex with
positive area**; **every output number is finite** (also for degenerate inputs: zero-length, overlapping,
shallow tees). Generators include walls shorter than their neighbours' thickness, tees at shallow angles (≥ 5°)
and collinear nodes with unequal thickness.

### 4.5 Wall and opening ops (`src/ops/walls.ts`, `src/ops/openings.ts`, `src/walls/edit.ts`)

```ts
export interface StructureReport {
  shrunkOpeningIds: Id[];      // R-25 shrink
  deletedOpeningIds: Id[];     // R-25 delete (< 30 cm) → undoable toast
  clampedWallIds: Id[];        // thickness clamp (recalibration)
  detachedEnds: EndRef[];      // tees broken because projection missed the host (§2.1d)
  droppedWallIds: Id[];        // walls not written / deleted because shorter than MIN_WALL_LENGTH_CM
}
export interface NewWall { id: Id; a: Vec2; b: Vec2 }

export function addWalls(doc: ProjectDoc, walls: NewWall[], opts?: { source?: WallSource;
  thicknessCm?: number; heightCm?: number; detectionRunId?: Id | null; confidence?: Record<Id, number> }): StructureReport;
  // endpoints within JOIN_TOLERANCE_CM of existing endpoints are written with exactly equal coordinates;
  // within tolerance of a centre-line they are projected onto it (tee).
export function moveEndpoints(doc: ProjectDoc, refs: EndRef[], delta: Vec2, opts: { detach: boolean }): StructureReport;
  // detach=false: every endpoint joined to a moved one moves too; tees on moved hosts are re-projected
  // along their own wall direction (§2.1d). detach=true (Alt): only the given endpoints move.
export function moveWalls(doc: ProjectDoc, wallIds: Id[], delta: Vec2): StructureReport;
  // a moved wall's own T-attached end is re-projected onto its (unmoved) host along the moved wall's direction
  // (§2.1d mirrored); if the projection misses the host, the end detaches (reported in detachedEnds).
export function setWallLength(doc: ProjectDoc, wallId: Id, lengthCm: number): StructureReport; // a fixed, b moves; neighbours at b follow
export function setWallProps(doc: ProjectDoc, wallId: Id, patch: { thicknessCm?: number; heightCm?: number }): StructureReport;
export function applyHeightToAllWalls(doc: ProjectDoc, heightCm: number): void;
export function splitWall(doc: ProjectDoc, wallId: Id, sCm: number, newWallId: Id): StructureReport; // Should
export function deleteStructure(doc: ProjectDoc, sel: { wallIds: Id[]; openingIds: Id[] }): void;  // cascades openings

export function placeOpening(doc: ProjectDoc, opening: Opening): StructureReport;
  // fitOpening into the clear span with ≥ 5 cm gaps; DomainError('NO_ROOM') if it cannot fit at ≥ 30 cm
export function updateOpening(doc: ProjectDoc, id: Id, patch: Partial<Pick<Opening,
  'offsetCm' | 'widthCm' | 'heightCm' | 'sillCm' | 'type' | 'status' | 'hinge' | 'swing'>>): StructureReport;
// refitOpenings / fitOpening live in walls/openingFit.ts (A§4.4, WP-01)
```

**Degenerate walls (A2).** `addWalls` (and therefore `acceptDetection`) skips any wall shorter than
`MIN_WALL_LENGTH_CM` and lists it in `droppedWallIds`. The edit ops `moveEndpoints`, `moveWalls`, `setWallLength`
and `splitWall` throw `DomainError('DEGENERATE_WALL')` instead of writing one, and `DomainError('OUT_OF_WORLD')`
if any coordinate would leave `±WORLD_EXTENT_CM`. Tools and the inspector validate before calling; gestures keep
their last valid preview (A§7.3).

Every structure op ends with `refitOpenings` on the walls it touched (R-25). Confirming a suggested opening =
`updateOpening(id, { status: 'confirmed', type })`; dismissing = `deleteStructure({ openingIds: [id] })`.

### 4.6 Calibration and recalibration (`src/calibration`, `src/ops/calibration.ts`)

```ts
export function cmPerPx(cal: Calibration): number;               // lengthCm / |p2 − p1|
export function rasterToWorld(p: Vec2, s: number): Vec2;         // (u·s, v·s)
export function worldToRaster(p: Vec2, s: number): Vec2;
export type CalibrationWarning = 'short-line' | 'unusual-scale';  // R-12: < 50 px; extent < 200 or > 10 000 cm
export function calibrationWarnings(cal: Calibration, raster: { widthPx: number; heightPx: number }): CalibrationWarning[];

export interface RescaleReport extends StructureReport { k: number }
/** R-13, one rule: walls (endpoints, thickness), opening offsets/widths, default thickness and placement x/y
 *  in EVERY layout scale by k about the origin; heights, sills, elevations and W×D×H never scale; then
 *  thickness clamp [2, 100], delete walls shorter than MIN_WALL_LENGTH_CM (with their openings, reported in
 *  droppedWallIds) and refitOpenings. Throws DomainError('OUT_OF_WORLD') — and changes nothing — if any scaled
 *  coordinate would leave ±WORLD_EXTENT_CM; the UI shows "This scale would place the plan outside the
 *  supported area". */
export function rescaleDocument(doc: ProjectDoc, k: number): RescaleReport;
/** Op: sets calibration; if one existed, rescales with k = s_new / s_old and returns the report. */
export function setCalibration(doc: ProjectDoc, cal: Calibration): RescaleReport | null;
export function rescalePercentLabel(k: number): string;          // 'grows by 7.3 %' / 'shrinks by 2.0 %'
```

View state is not in the document, so after a recalibration step (and its undo/redo) the view slice scales
`camera3D.position/target` by `k` (resp. `1/k`); `camera2D` is in raster px and needs nothing.

### 4.7 Items (`src/items`)

```ts
export interface CatalogEntry {
  type: CatalogType; label: string;
  defaults: { widthCm: number; depthCm: number; heightCm: number };   // §3.7 R-30 table
  defaultColor: HexColor;
  collides: boolean;                                                   // rug: false
}
export const CATALOG: readonly CatalogEntry[];
export function catalogEntry(type: CatalogType): CatalogEntry;

/** Procedural parts in the ITEM-LOCAL 3D frame, cm:
 *  x ∈ [−W/2, W/2] (width), y ∈ [0, H] (up), z ∈ [−D/2, D/2] (depth), +z = FRONT (= plan local +y).
 *  Box: center + size. Cylinder: axis along y, size = [diameter, height, diameter].
 *  shade multiplies the item colour (0.5–1.2) so parts are distinguishable. */
export interface Part { shape: 'box' | 'cylinder'; center: Vec3; size: Vec3; shade: number }
export function buildParts(spec: Pick<ItemSpec, 'kind' | 'catalogType' | 'widthCm' | 'depthCm' | 'heightCm'>): Part[];
  // 'box' → one full box; 'model' → [] (rendered from the GLB); 'catalog' → per-type builder.
  // Geometry derives ONLY from W×D×H (R-30). Proportional sizes with absolute clamps,
  // e.g. bed mattress top at 0.5·H, headboard to full H at the back (z = −D/2).

export function newPlacementFromSpec(spec: ItemSpec, args: { id: Id; layoutId: Id; lineageId: Id;
  libraryItemId: Id | null; xCm: number; yCm: number; rotationDeg?: number; sortIndex: number }): Placement;

// src/items/footprint.ts
export interface Pose { xCm: number; yCm: number; rotationDeg: number }
export interface ItemBox { widthCm: number; depthCm: number; heightCm: number; elevationCm: number }
export function footprintCorners(box: Pick<ItemBox, 'widthCm' | 'depthCm'>, pose: Pose): [Vec2, Vec2, Vec2, Vec2];
  // order: back-left, back-right, front-right, front-left (local (−W/2,−D/2), (W/2,−D/2), (W/2,D/2), (−W/2,D/2))
export function frontTick(box: Pick<ItemBox, 'widthCm' | 'depthCm'>, pose: Pose): { a: Vec2; b: Vec2 };
export function localToWorld(pose: Pose, p: Vec2): Vec2;
export function worldToLocal(pose: Pose, p: Vec2): Vec2;
export function lockedResize(base: { w: number; d: number; h: number }, changed: 'w' | 'd' | 'h', value: number): { w: number; d: number; h: number };
```

The 2D glyph (A§7.6) is the **top-down projection of `buildParts`**, so 2D and 3D can never disagree.

### 4.8 GLB math (`src/glb`)

```ts
export const ORIENTATIONS: readonly Quat[];   // the 24 axis-aligned rotations, ORIENTATIONS[0] = identity
/** One button press: 90° about a WORLD axis, applied after the previous ones: q' = r · q. Result is snapped to
 *  the nearest member of ORIENTATIONS by |dot| (q and −q are the same rotation; kills float drift). */
export function rotateOrientation(q: Quat, axis: 'x' | 'y' | 'z', dir: 1 | -1): Quat;
export function snapToOrientation(q: Quat): Quat;
export interface Box3Like { min: Vec3; max: Vec3 }
/** R-35 steps 4–5. Returns the transform applied AFTER the orientation: first translate, then scale.
 *  translate = (−cx, −minY, −cz); scale = (W/100/sx, H/100/sy, D/100/sz) (metres, X→W, Y→H, Z→D).
 *  Zero-extent guard: an axis with extent < 1e-4 m (e.g. a flat rug plane) gets scale 1, never Infinity/NaN. */
export function normalizationTransform(orientedBoxM: Box3Like, dims: { widthCm: number; depthCm: number; heightCm: number }):
  { translate: Vec3; scale: Vec3 };
/** Prefill from oriented bbox × 100. Implausible if longest side > 20 m or < 1 cm: keep ratios, longest = 100 cm. */
export function prefillDims(orientedBoxM: Box3Like): { widthCm: number; depthCm: number; heightCm: number; implausible: boolean };
export const GLB_LIMITS = { maxBytes: 50 * 1024 ** 2, maxTriangles: 2_000_000, warnTriangles: 200_000 } as const;
```

### 4.9 Arrangement (`src/arrange`) — snapping, collisions, clearances, warnings

```ts
// src/arrange/tolerance.ts (R-42)
export function snapToleranceCm(screenPx: number, cmPerScreenPx: number): number; // clamp(px·cm/px, 2, 30)

// wall drawing (R-22)
export interface DrawSnapInput {
  point: Vec2; anchor: Vec2 | null;            // anchor = previous chain vertex
  walls: Record<Id, Wall>; geometry: WallGeometry;
  dominantAngleDeg: number; toleranceCm: number; enabled: boolean;   // enabled=false when Alt
}
export type DrawSnapTarget =
  | { kind: 'endpoint'; ref: EndRef } | { kind: 'centreline'; wallId: Id; sCm: number }
  | { kind: 'angle'; angleDeg: number };
export function snapDrawPoint(i: DrawSnapInput): { point: Vec2; target: DrawSnapTarget | null };
  // priority endpoint > centre-line > angle (dominant + k·45° within ±5°)

// measure (R-52, M6)
export function snapMeasurePoint(point: Vec2, geo: WallGeometry, placements: readonly Placement[], toleranceCm: number):
  { point: Vec2; target: 'wall-corner' | 'wall-face' | 'item-corner' | 'item-edge' | null };

// item snapping (R-42, R-43, R-44)
export interface ItemSnapInput {
  box: ItemBox; pose: Pose;                     // proposed (unsnapped) pose
  faces: readonly FaceSegment[];                // geometry.faces; filtered by z-overlap internally
  others: readonly { id: Id; box: ItemBox; pose: Pose }[];   // R-43 (Should); [] until then
  toleranceCm: number; gridCm: number | null;   // grid: 5 when G is on
  enabled: boolean;                             // false when Alt
}
export interface ItemSnapResult {
  pose: Pose;
  snapped: { edge: 'front' | 'back' | 'left' | 'right';
             target: { kind: 'wall'; face: FaceSegment } | { kind: 'item'; id: Id } }[];
  grid: boolean;
}
export function snapItem(i: ItemSnapInput): ItemSnapResult;
  // 1) candidate faces: z-range overlaps [elev, elev+H], within tolerance, edge within 10° of parallel;
  // 2) best face: rotate to exactly parallel, translate edge flush (also pulls out penetration ≤ tol);
  // 3) second face roughly perpendicular to the first (corner) snaps the other axis;
  // 4) item edges (R-43) only on axes not wall-snapped; 5) grid on remaining axes (centre to 5 cm).

// collisions + warnings (R-46..R-48, R-50)
export const COLLISION_EPS_CM = 0.5;
export type WarningKind = 'item-item' | 'item-wall' | 'blocks-door';
export interface Warning { kind: WarningKind; placementId: Id; otherId: Id; depthCm: number }
export interface CollisionWorld { /* opaque: arrays of blockers, door sectors and static items with precomputed AABBs */ }
export function buildCollisionWorld(args: { geometry: WallGeometry; doors: DoorSwing[];
  placements: readonly Placement[]; exclude?: ReadonlySet<Id> }): CollisionWorld;
export function checkPlacements(world: CollisionWorld, subjects: readonly Placement[]): Warning[]; // ≤ 4 ms for 1–20 subjects at 200 items
export function computeLayoutWarnings(doc: ProjectDoc, layoutId: Id, geometry: WallGeometry): Warning[]; // full pass
export function warningsByPlacement(ws: readonly Warning[]): Map<Id, Warning[]>; // item-item listed on both items

// distance feedback (R-51)
export interface Clearance { side: 'front' | 'back' | 'left' | 'right'; from: Vec2; to: Vec2; distanceCm: number }
export function measureClearances(box: ItemBox, pose: Pose, faces: readonly FaceSegment[], maxCm?: number): Clearance[]; // default 500
```

Collision rules: item–item = OBB SAT penetration depth > 0.5 cm **and** vertical overlap > 0.5 cm, both
`collides`. Item–wall = against `Blocker`s (convex SAT + z-ranges) > 0.5 cm, so a window frees only the region
above its sill. Blocks-door = confirmed door's `sector` overlapped by a colliding item with elevation < 200 cm.

### 4.10 Item, layout, detection and settings ops

```ts
// src/ops/items.ts
export function addPlacements(doc: ProjectDoc, ps: Placement[]): void;
export function updatePlacements(doc: ProjectDoc, patches: Record<Id, Partial<Omit<Placement, 'id' | 'layoutId' | 'lineageId'>>>): void;
export function setPoses(doc: ProjectDoc, poses: Record<Id, Pose>): void;        // drags, nudges
export function rotatePlacements(doc: ProjectDoc, ids: Id[], deltaDeg: number, pivot: 'each' | 'group'): void;
export function duplicatePlacements(doc: ProjectDoc, copies: { sourceId: Id; newId: Id; newLineageId: Id }[], offsetCm?: number): void; // 20
export function deletePlacements(doc: ProjectDoc, ids: Id[]): void;

// src/ops/layouts.ts
export function createLayout(doc: ProjectDoc, l: Layout): void;
export function duplicateLayout(doc: ProjectDoc, sourceId: Id, target: Layout, idMap: Record<Id, Id>): void; // keeps lineageId (R-59)
export function renameLayout(doc: ProjectDoc, id: Id, name: string): void;
export function deleteLayout(doc: ProjectDoc, id: Id): void;   // DomainError('LAST_LAYOUT') if only one; cascades placements

// src/ops/settings.ts
export function updateSettings(doc: ProjectDoc, patch: Partial<ProjectSettings>): void;

// src/ops/detection.ts (R-17, R-20, §4.7)
export interface AcceptInput {
  runId: Id | null;
  walls: { id: Id; a: Vec2; b: Vec2; thicknessCm: number; confidence: number }[];
  openings: Opening[];               // status 'suggested', ids pre-allocated, wallId → new wall ids,
                                     // offsetCm = centre (A§5.2)
  medianThicknessCm: number;         // LENGTH-WEIGHTED MEDIAN of the accepted walls' thicknesses,
                                     // computed in apps/web detection/toAcceptInput.ts (WP-21)
                                     // (not stats.typicalThicknessCm, which is a mode)
  dominantAngleDeg: number;
}
export function acceptDetection(doc: ProjectDoc, input: AcceptInput): StructureReport;
  // addWalls(source 'auto') + placeOpening each (openings whose wall was dropped are dropped; NO_ROOM ones are
  // skipped and reported); on the FIRST accept only, sets defaultWallThicknessCm, dominantAngleDeg and
  // firstDetectionAccepted. Never modifies existing walls (R-20). The caller re-runs filterAgainstExisting
  // against the CURRENT document first (A§7.10).
```

### 4.11 Layout diff, exports, walk (`src/layouts`, `src/export`, `src/walk`)

```ts
export interface LayoutDiff {
  onlyA: Placement[]; onlyB: Placement[];
  changed: { a: Placement; b: Placement; moved: boolean; rotated: boolean; resized: boolean }[]; // > 1 cm / > 0.5°
  unchanged: { a: Placement; b: Placement }[];
}
export function diffLayouts(a: readonly Placement[], b: readonly Placement[]): LayoutDiff;
  // match by equal lineageId; duplicates of a lineageId within a layout pair in sortIndex order

export function itemsCsv(args: { layoutName: string; placements: readonly Placement[];
  warnings: ReadonlyMap<Id, Warning[]>; assetNames?: ReadonlyMap<Id, string> }): string;
  // columns per R-65, '#' = 1-based rank by sortIndex, UTF-8 BOM, CRLF, RFC 4180 quoting
export function legendNumbering(placements: readonly Placement[]): Map<Id, number>;   // shared by CSV and 2D legend
export function slugify(s: string): string;
export function exportFileName(project: string, layout: string, kind: '2d' | '3d' | 'items', date: Date): string; // R-66
export function planExportBounds(geo: WallGeometry, placements: readonly Placement[],
  rasterWorld: { widthCm: number; heightCm: number } | null): { min: Vec2; max: Vec2 };  // walls ∪ items + 50 cm (R-63)

export function walkBlockingSegments(geo: WallGeometry): { p: Vec2; q: Vec2 }[];   // faces; windows block, doors/passages don't
export function walkStep(pos: Vec2, delta: Vec2, radiusCm: number, segs: readonly { p: Vec2; q: Vec2 }[]): Vec2; // slide along walls
```

### 4.12 Test fixtures (`src/testing`, exported as `@hvm/domain/testing`)

All deterministic (fixed ids). WP-00 creates the folder with one file per owner, so no file is shared:

| File | Builders | Owner |
|---|---|---|
| `testing/structure.ts` | `fixtureDoc.empty()`, `.lRoom()`, `.tJunction()`, `.xJunction()`, `.apartment()` (≈ 20 walls, 4 doors, 3 windows), `.withSuggestedOpenings()` | WP-01 |
| `testing/items.ts` | `.furnished(n)` (apartment + n placements incl. all catalog types), `.n01()` (150 walls, 200 placements incl. 20 model placements: N-01) | WP-05 |
| `testing/layouts.ts` | `.twoLayouts()`, `.threeLayoutLineage()` | WP-08 |
| `testing/arbitraries.ts` | fast-check arbitraries: walls, nodes, docs, op sequences (A§9.2) | WP-01 (geometry) + WP-06 (op sequences, own file `testing/opArbitraries.ts`) |

---

## 5. `packages/detection` — public API

Pure TS over typed arrays. Every stage is a standalone, individually tested function; `runDetection` composes
them. Runs unchanged in Node (tests, bench) and in the Web Worker.

**Offset convention (normative, everywhere in the codebase):** every `offsetCm` — `Opening`,
`SuggestedOpening`, `GroundTruthFile.openings`, the dump script and the bench metrics — is the **centre-line
distance from the wall's `a` to the opening's centre**. Internal intervals are named `s0/s1` and never called
offset.

### 5.1 Image types

```ts
export interface RgbaImage { width: number; height: number; data: Uint8ClampedArray }  // row-major RGBA
export interface GrayImage { width: number; height: number; data: Uint8Array }         // 0..255
export interface Mask      { width: number; height: number; data: Uint8Array }         // 0 | 1
export interface FloatField{ width: number; height: number; data: Float32Array }       // e.g. distance transform
// RectPx, Rgb, DetectionParams, DetectionOutcome, StageName: defined in @hvm/domain (src/detection/types.ts),
// re-exported here.
/** Affine map from detection working-resolution px to world cm: world = (p · cmPerWorkPx) + originCm */
export interface WorkToWorld { cmPerWorkPx: number; originCm: Vec2 }
```

### 5.2 Parameters and result

```ts
// in @hvm/domain src/detection/types.ts:
export interface RectPx { x: number; y: number; width: number; height: number }       // working-raster px
export type Rgb = [number, number, number];
export interface DetectionParams {
  roiPx: RectPx;                    // default: whole raster
  colorSamples: Rgb[];              // [] ⇒ grayscale path
  sensitivity: -2 | -1 | 0 | 1 | 2; // threshold shift (±5–10 %) or ΔE tolerance with colour samples
  minThicknessCm: number;           // 5
  maxThicknessCm: number;           // 50
  style: 'auto' | 'filled' | 'outlined';   // 'auto' = 'filled' until R-68
}
export type DetectionOutcome = 'good' | 'partial' | 'failed';
export type StageName = 'resample' | 'binarize' | 'consolidate' | 'despeckle' | 'wallMask' | 'orientation'
  | 'skeleton' | 'trace' | 'segments' | 'merge' | 'join' | 'additive' | 'score';

// in @hvm/detection:
export interface DetectionInput {
  roiImage: RgbaImage;              // the ROI crop of the working raster (worker crops while decoding)
  cmPerPx: number;                  // calibration of the working raster
  params: DetectionParams;
  existing?: { walls: Wall[]; openings: Opening[] };   // R-20 additive filter
}
export interface DetectionHooks { onProgress?(stage: StageName, fraction: number): void; now?(): number }

export interface DetectedWall {
  tempId: string;                   // 'w0', 'w1', … (stable within one result)
  a: Vec2; b: Vec2;                 // world cm
  thicknessCm: number;
  confidence: number;               // [0, 1]; < 0.5 flagged (orange dashed)
  danglingA: boolean; danglingB: boolean;  // red dots (R-17)
}
export interface SuggestedOpening {
  tempId: string; wallTempId: string;
  offsetCm: number; widthCm: number;       // offsetCm = distance from the wall's a to the opening CENTRE
  guessedType: 'door' | 'window';           // 'door' unless image evidence says window (R-21 Should)
}
export type FailureReason = 'no-segments' | 'low-coverage' | 'density' | 'crash' | 'timeout' | 'raster-unreadable';
export type DetectionSuggestion = 'shrink-region' | 'pick-wall-colour' | 'raise-sensitivity' | 'draw-manually'
  | 'outline-not-closed';
export interface DetectionResult {
  outcome: DetectionOutcome;
  failureReason: FailureReason | null;
  walls: DetectedWall[];            // populated even when failed ("Show anyway")
  openings: SuggestedOpening[];
  suggestions: DetectionSuggestion[];
  stats: {
    coverage: number;               // §4.5
    densityMPerM2: number;
    largestCycleAreaM2: number;
    typicalThicknessCm: number;     // T = mode of 2·DT (§4.2); NOT the Accept default (see AcceptInput)
    dominantAngleDeg: number;       // θ₀ in [0, 90)
    binarization: 'otsu' | 'sauvola' | 'color';
    overThickRemovedFraction: number;  // share of mask removed by the top-hat (drives 'pick-wall-colour')
    droppedAsDuplicates: number;    // R-20
  };
  mask: { image: Mask; toWorld: WorkToWorld } | null;   // "Show what the detector sees" (the worker turns it into
                                                        // a coloured ImageBitmap before posting, A§7.10)
  timingsMs: Partial<Record<StageName, number>>;
}
```

### 5.3 Stage signatures (`src/stages`, `src/image`, `src/morph`)

```ts
// image
export function resampleToWorking(img: RgbaImage, cmPerPx: number, opts?: { targetCmPerPx?: number; maxSide?: number }):
  { image: RgbaImage; cmPerWorkPx: number };        // area-average; 1.5 cm/px; never upscale; cap 4000 px
export function toGray(img: RgbaImage): GrayImage;   // luma, alpha flattened onto white
export function deltaE76(a: Rgb, b: Rgb): number;    // CIE76 via Lab

// morph (all O(n) via exact Euclidean distance transform, Felzenszwalb–Huttenlocher)
export function edt(mask: Mask, of: 0 | 1): FloatField;    // distance to nearest pixel NOT equal to `of`
export function erodeDisk(m: Mask, radiusPx: number): Mask;
export function dilateDisk(m: Mask, radiusPx: number): Mask;
export function openDisk(m: Mask, radiusPx: number): Mask;
export function closeDisk(m: Mask, radiusPx: number): Mask;
export function components(m: Mask): { labels: Int32Array; count: number; bbox: RectPx[]; area: number[] };

// stages (one file each)
export function binarize(img: RgbaImage, p: Pick<DetectionParams, 'colorSamples' | 'sensitivity'>):
  { mask: Mask; method: 'otsu' | 'sauvola' | 'color'; bimodality: number };       // §4.1 2–3
export function consolidateFineHatch(m: Mask, cmPerWorkPx: number): Mask;          // closing ⌀ ≈ 3 cm (§4.1 4)
export function despeckle(m: Mask, cmPerWorkPx: number, minThicknessCm: number): Mask;   // §4.1 5
export function buildWallMask(m: Mask, cmPerWorkPx: number, t: { minCm: number; maxCm: number }):
  { mask: Mask; overThickRemovedFraction: number };                                // opening + white top-hat (§4.2)
export function typicalThicknessPx(wallMask: Mask, skeleton: Mask, dt: FloatField): number;  // mode of 2·DT
export function dominantOrientation(gray: GrayImage, mask: Mask): number;          // degrees in [0, 90)
export function skeletonize(m: Mask): Mask;                                         // Zhang–Suen over a foreground list
export function pruneSpurs(skel: Mask, minLengthPx: number): Mask;
export interface Polyline { points: Vec2[] }                                        // work px
export function traceSkeleton(skel: Mask): Polyline[];                              // between junction/end pixels
export interface RawSegment { id: number;               // stable across merge/join/prune (new ids for fused segments)
  a: Vec2; b: Vec2; thicknessPx: number; thicknessCv: number; support: number }
/** Bridged gap (§4.3 7), stored as ABSOLUTE work-px endpoints so trimming a segment's ends cannot shift it. */
export interface GapPx { segId: number; p0: Vec2; p1: Vec2; guessedType: 'door' | 'window' }
export type JoinedEnds = Map<number, { a: boolean; b: boolean }>;   // keyed by segment id
export function extractSegments(lines: Polyline[], dt: FloatField, wallMask: Mask, o: {
  T: number; theta0Deg: number; maxThicknessPx: number }): RawSegment[];           // RDP ε=0.4T, ±3° regularize, drop > max, extend ends T/2
export function mergeAndBridge(segs: RawSegment[], o: { T: number; cmPerWorkPx: number; gray: GrayImage }):
  { segments: RawSegment[]; gaps: GapPx[] };                                       // §4.3 7
export function joinCorners(segs: RawSegment[], gaps: GapPx[], o: { T: number; cmPerWorkPx: number }):
  { segments: RawSegment[]; gaps: GapPx[]; joinedEnds: JoinedEnds };               // §4.3 8–9 (prune drops gaps of pruned segs)
export function scoreAndClassify(args: { segments: RawSegment[]; joined: JoinedEnds; wallMask: Mask; cmPerWorkPx: number;
  overThickRemovedFraction: number }): Pick<DetectionResult, 'outcome' | 'failureReason' | 'suggestions' | 'stats'>
  & { confidence: Map<number, number> };
export function toWorld(args: { segments: RawSegment[]; joinedEnds: JoinedEnds; confidence: Map<number, number>;
  gaps: GapPx[]; map: WorkToWorld }): Pick<DetectionResult, 'walls' | 'openings'>;  // work px → world cm;
  // a gap becomes offsetCm = projection of its midpoint onto the final segment, widthCm = |p1 − p0|

// src/additive.ts (R-20)
export function filterAgainstExisting(result: DetectionResult, existing: { walls: Wall[]; openings: Opening[] }): DetectionResult;
  // 1) drop proposals whose centre-line lies within max(T/2, 5 cm) of an existing wall over ≥ 50 % of length;
  // 2) JOIN RADIUS = max(T, 15 cm) (as §4.3 step 8): each surviving endpoint within that radius of an existing
  //    endpoint is moved to EXACTLY that endpoint's coordinates (node); else within that radius of an existing
  //    centre-line interior it is extended/trimmed along its own direction to the intersection with that
  //    centre-line (tee, exact projection). Existing walls are never moved. addWalls then sees exact
  //    coincidence (≤ JOIN_TOLERANCE_CM) and joins them.
  // 3) re-derive dangling flags. Pure and cheap (a few ms): also run on the main thread at Accept (A§7.10).
  // Test: an existing wall ending 10 cm short of a detected wall's end → joined exactly.

// src/pipeline.ts
export function runDetection(input: DetectionInput, hooks?: DetectionHooks): DetectionResult;  // never throws on bad images: returns failed
```

### 5.4 Ground truth format (`src/bench/groundTruth.ts`, zod-validated)

Used by the synthetic generator, `samples/plans/<name>.json` (R-67) and the dump script.

```ts
export interface GroundTruthFile {
  version: 1;
  source: 'synthetic' | 'real';
  raster: string;                         // working-raster PNG, relative to the JSON ('<name>.raster.png')
  calibration: { p1: Vec2; p2: Vec2; lengthCm: number };   // working-raster px
  roiPx: RectPx;
  colorSamples?: Rgb[];
  tags: Array<'clean' | 'noisy' | 'filled' | 'hatched-fine' | 'hatched-coarse' | 'outlined'
              | 'light-fill' | 'shaded-touching'>;
  walls: { a: Vec2; b: Vec2; thicknessCm: number }[];       // world cm; continuous through openings
  openings: { wall: number; offsetCm: number; widthCm: number; type: OpeningType }[];  // offsetCm = centre
}
```

The dump script and the generator compute `roiPx`/calibration with `@hvm/domain` `rasterToWorld`/`worldToRaster`
(ROI for hand-traced projects = wall bbox + 50 cm, rounded outward to whole px) so the rule lives in one place.
`samples/plans/README.md` (committed) explains how to add a real plan: import it in the app, calibrate, trace
the walls by hand, run `pnpm fixture:dump -- --project <id> --name <name> --tags clean,filled`, and re-run
`pnpm bench`.

### 5.5 Synthetic generator (`src/synth`, pure) and Node tools (`tools/`)

```ts
export type SynthVariant = 'clean-filled' | 'clean-hatched-fine' | 'light-fill' | 'shaded-touching'
  | 'outlined' | 'hatched-coarse';
export interface SynthOptions {
  seed: number; variant: SynthVariant;
  noisy?: { rotateDeg: number; gaussianSigma: number; blurPx: number };   // JPEG step applied by tools/
  cmPerPx?: number;                 // default: seeded in [0.8, 2.5]
  longSidePx?: number;              // force a size (timing fixtures use a 4000 px working size)
}
export interface SynthPlan { image: RgbaImage; truth: Omit<GroundTruthFile, 'raster'> }
export function generatePlan(o: SynthOptions): SynthPlan;
export const GATED_SET: readonly SynthOptions[];    // ≥ 20 clean filled + fine-hatched, ≥ 5 shaded-touching,
                                                    // incl. TIMING_SET
export const TIMING_SET: readonly SynthOptions[];   // ≥ 2 (one filled, one fine-hatched) whose working image hits
                                                    // the 4000 px cap: e.g. a 60 × 40 m multi-unit floor at 1.5 cm/px
export const NOISY_SET: readonly SynthOptions[];    // ≥ 10, incl. ≥ 1 at the 4000 px cap
export const REPORT_SET: readonly SynthOptions[];   // ≥ 5 outlined + ≥ 5 hatched-coarse (+ light-fill)
```

Generator internals: seeded PRNG (mulberry32); random orthogonal apartment graph (outer rectangle or L-shape,
recursive room splits, a few 45° walls); walls rasterized as filled polygons from **the domain solids**
(`computeWallGeometry`), so the ground truth matches the contract; decorations: text-like glyph strokes,
dimension lines with ticks, door arcs, window line-triples, furniture outlines, legend/title block, wide
margins; variant-specific fills (fine hatch ≤ 3 cm spacing, light partitions, shaded floor areas touching walls,
double-line outlines, coarse hatch up to 0.6·T). The raster primitives (scanline polygon fill, thick lines,
arcs, box blur, Gaussian noise, rotation) live in `src/synth/raster.ts`.

`tools/` (Node only, `tsx`): `png-io.ts` (pngjs), `jpeg.ts` (jpeg-js q=60 round trip), `synth-dump.ts`
(writes `fixtures/synthetic/<variant>-<seed>.{png,json}` for eyeballing), `bench.ts` (A§9.4).

---

## 6. `packages/shared` — API contract and file sniffing

### 6.1 Schemas (`src/schemas`)

zod schemas for every domain type that crosses the wire: `Vec2Schema`, `WallSchema`, `OpeningSchema`,
`LayoutSchema`, `PlacementSchema`, `ProjectSettingsSchema`, `CalibrationSchema`, `ProjectDocSchema`,
`ViewStateSchema`, `AppSettingsSchema`, `ItemSpecSchema`, `LibraryItemInputSchema`, `ModelImportMetaSchema`,
`DetectionRunInputSchema`. Ranges come from `@hvm/domain` `limits.ts`. Each schema has a compile-time check:

```ts
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const _wall: Equals<z.infer<typeof WallSchema>, Wall> = true;   // fails typecheck on drift
```

**Every number is `.finite()`**; every world coordinate (wall endpoints, placement x/y) is within
`±WORLD_EXTENT_CM`; walls are ≥ `MIN_WALL_LENGTH_CM` long. `ProjectDocSchema` also refines referential integrity
(opening.wallId exists, placement.layoutId exists, ≥ 1 layout); violations → 400 `VALIDATION_FAILED` with the
path. The same schema runs client-side after every op in dev/test builds (A§7.2), so violations surface at the
op that caused them, not at the next save.

### 6.2 DTOs and routes (`src/api`)

```ts
export interface ProjectSummary { id: Id; name: string; createdAt: IsoDateTime; updatedAt: IsoDateTime;
  thumbnailUrl: string | null; hasPlan: boolean }
export interface PlanFileDto { id: Id; originalName: string; mime: PlanMime; sizeBytes: number;
  originalUrl: string; rasterUrl: string; widthPx: number; heightPx: number;
  originalWidthPx: number; originalHeightPx: number; pdfPageCount: number | null; downscaled: boolean }
export type PlanMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
export interface ProjectBundle { project: ProjectSummary; doc: ProjectDoc; rev: number;
  viewState: ViewState | null; plan: PlanFileDto | null;
  modelAssets: ModelAssetDto[] }          // every asset referenced by the document's placements
export interface SaveDocRequest { baseRev: number; doc: ProjectDoc }
export interface SaveDocResponse { rev: number; updatedAt: IsoDateTime; overwroteNewer: boolean }
/** thumbnailUrl rule: catalog/box items → null (the UI draws the 2D glyph from buildParts);
 *  model items → the asset's thumbnail (thumbs/model-<assetId>.png). */
export interface LibraryItemDto extends LibraryItem { thumbnailUrl: string | null }
export type LibraryItemInput = ItemSpec;   // kind 'catalog' | 'box' | 'model' (model ⇒ existing modelAssetId)
export interface ModelAssetDto extends ModelAsset { fileUrl: string; thumbnailUrl: string | null }
export interface ModelImportMeta { name: string; widthCm: number; depthCm: number; heightCm: number;
  color: HexColor; orientation: Quat; orientedBBoxM: { min: Vec3; max: Vec3 }; triangleCount: number }
export interface PlanUploadMeta { widthPx: number; heightPx: number; originalWidthPx: number;
  originalHeightPx: number; pdfPageCount: number | null; downscaled: boolean }
export interface DetectionRunInput { params: DetectionParams; outcome: DetectionOutcome; coverage: number;
  durationMs: number; wallCount: number }
export interface ApiErrorBody { error: { code: ApiErrorCode; message: string; details?: unknown } }
export type ApiErrorCode = 'VALIDATION_FAILED' | 'NOT_FOUND' | 'CONFLICT' | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE' | 'FILE_INVALID' | 'FORBIDDEN_HOST' | 'INTERNAL';
export const routes = { projects: '/api/projects', project: (id: Id) => `/api/projects/${id}`, /* … */ } as const;
```

(`DetectionParams`/`DetectionOutcome` come from `@hvm/domain`, A§3.1.)

### 6.3 File sniffing (`src/files`, pure, used by web *and* server)

```ts
export type SniffedKind = 'png' | 'jpeg' | 'webp' | 'pdf' | 'glb' | 'gltf-json' | 'unknown';
export function sniff(head: Uint8Array): SniffedKind;                 // magic bytes; first 16 bytes suffice
export interface ImageHeader { width: number; height: number; exifOrientation: number /* 1..8, 1 = none */ }
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array>;   // Blob.slice or fs read
export function readImageHeader(read: ByteReader, size: number, kind: 'png' | 'jpeg' | 'webp'): Promise<ImageHeader | null>;
  // PNG IHDR; WebP VP8/VP8L/VP8X; JPEG: walks the marker segments by length (APPn/ICC segments of any size are
  // skipped by reading only their headers) up to SOFn, reading EXIF orientation from APP1 on the way.
  // Width/height are AFTER applying orientation 5–8 (swapped). null ⇒ corrupt.
export const IMAGE_LIMITS = { maxBytes: 100 * 1024 ** 2, maxPixels: 150_000_000, workingMaxSide: 8000,
  lowResSide: 800, pdfMaxSide: 6000, pdfDpi: 300, thumbMaxSide: 400,
  defaultMaxTextureSize: 4096 } as const;   // used by the raster worker before any WebGL context exists
export interface GltfJsonCheck { ok: boolean; reason?: 'not-gltf2' | 'external-refs' | 'unsupported-extension';
  extension?: string; json?: unknown }
export function readGlbJson(bytes: Uint8Array): unknown | null;       // GLB header + JSON chunk
export function checkGltfJson(json: unknown): GltfJsonCheck;
  // asset.version '2.0'; every buffers[].uri / images[].uri is a data: URI (or absent in GLB);
  // extensionsRequired ⊆ SUPPORTED_REQUIRED_EXTENSIONS; KHR_texture_basisu ⇒ unsupported-extension.
export const SUPPORTED_REQUIRED_EXTENSIONS: readonly string[];
  // = KHR_draco_mesh_compression, EXT_meshopt_compression, KHR_mesh_quantization, KHR_texture_transform,
  //   KHR_materials_unlit. Any other required extension (incl. KHR_texture_basisu) is rejected by name.
  //   Optional (extensionsUsed-only) extensions are always fine: three ignores unknown ones.
```

---

## 7. `apps/web` — application architecture

### 7.0 Source layout, seams and ownership

```
apps/web/src/
├─ main.tsx  router.tsx              bootstrap; routes '/', '/p/:projectId', '/p/:projectId?compare=a,b', '/dev/3d'
├─ api/        client.ts endpoints.ts           fetch wrapper (timeouts, ApiError), typed endpoint fns
├─ ui/         Button Dialog Toast Menu Tooltip NumberField LengthField ColorField icons.tsx …
├─ home/       HomeScreen ProjectCard NewProjectCard DropZone
├─ workspace/  WorkspaceScreen Header StepTabs ViewModeSwitch SaveIndicator StatusBar SplitPane Banners
│              LayoutSwitcher.tsx (placeholder → WP-42)  statusSlots.ts
├─ store/      store.ts docSlice.ts history.ts gesture.ts sessionSlice.ts viewSlice.ts autosave.ts selectors.ts
│              loadProject.ts navigationGuard.ts
├─ editor/
│  ├─ tools/      types.ts registry.ts select.ts (dispatcher) selectStructure.ts selectItems.ts pan.ts
│  │              calibrate.ts measure.ts wall.ts door.ts window.ts detectRegion.ts eyedropper.ts
│  ├─ gestures/   itemDrag.ts itemRotate.ts wallDrag.ts openingDrag.ts marquee.ts
│  ├─ keyboard/   keymap.ts shortcuts.ts capture.ts ShortcutOverlay.tsx   ('?' overlay, §5.3)
│  ├─ actions/    registry.ts common.ts structure.ts items.ts layouts.ts view.ts walk.ts detection.ts import.ts
│  └─ availability.ts                R-14 / step gating → { enabled, reason }
├─ plan2d/     PlanView.tsx viewport.ts renderer.ts hit.ts glyphs.ts dropItem.ts raster/ layers/<one file per layer>.ts
├─ view3d/     View3D.tsx SceneRoot.tsx Lights.tsx Floor.tsx Walls.tsx ProceduralItems.tsx ModelItems.tsx
│              ModelBoxesFallback.tsx Selection3D.tsx geometry/ models/ controls/ interaction/{picking,floorDrag,dropItem}.ts
│              export3d.ts dev/Fixture3DPage.tsx
├─ import/     planImport.ts pdf.ts ImportPlanFlow.tsx glb/
├─ detection/  DetectionDialog.tsx ProposalReview.tsx LowConfidenceChip.tsx useDetectionSubscriptions.ts
│              toAcceptInput.ts workerHost.ts protocol.ts
├─ panels/     toolbar/ inspector/{Inspector,registry,WallInspector,OpeningInspector,PlacementInspector,ProjectSettings}.tsx
│              items/ warnings/WarningsPanel.tsx library/
├─ compare/    CompareView.tsx (placeholder → WP-42) diffLayer.ts
├─ export/     ExportMenu.tsx exportItems.ts png2d.ts csv.ts download.ts
├─ workers/    raster.worker.ts rasterLoad.ts rasterPrepare.ts raster.protocol.ts detection.worker.ts
└─ testing/    hooks.ts (registerTestHook) + one hooks file per owner
```

**Seams (created by WP-00, A§11).** No file is written by two work packages. Every registry is created
**complete** — every `ToolId`, every action and shortcut of §5.3, every layer in its fixed order, every inspector
section, every export-menu item, every status-bar slot, every test hook — with each entry importing its
implementation from a per-owner file that WP-00 creates as a stub (`notImplemented('WP-20')` or a component that
renders nothing). Owners later fill only their own files; nobody edits a registry.

| Seam | Registry file (frozen after WP-00) | Implementation files and owners |
|---|---|---|
| Tools | `editor/tools/registry.ts` | `select.ts` dispatcher (WP-10b) → `selectStructure.ts` (WP-20) / `selectItems.ts` (WP-30) by hit kind and step; `pan.ts` (10b); `calibrate.ts`, `measure.ts` (10c; `measure.ts` transfers to WP-40 in Phase 5); `wall/door/window.ts` (WP-20); `detectRegion.ts`, `eyedropper.ts` (WP-21) |
| Actions + shortcuts | `editor/actions/registry.ts`, `editor/keyboard/shortcuts.ts` | `common.ts` (undo/redo/fit/view modes/escape — WP-10a); cross-kind actions (Delete, Mod+D, R, Shift+R, arrows, L) dispatch on `selection.kind` to `structure.ts` (WP-20) or `items.ts` (WP-30); `layouts.ts` (WP-42); `view.ts` (camera presets, cutaway — WP-11); `walk.ts` (P — WP-50) |
| 2D layers | `plan2d/layers/index.ts` (order fixed) | one file per layer, owner per A§7.6 table |
| Inspector | `panels/inspector/registry.ts` | `WallInspector`, `OpeningInspector` (incl. R-21 confirm/dismiss), `ProjectSettings` (WP-20); `PlacementInspector` (WP-30) |
| Export menu | `export/exportItems.ts` | 3D PNG (WP-11); 2D PNG, CSV (WP-40) |
| Status bar | `workspace/statusSlots.ts` | cursor/scale/zoom (WP-10b); warning count (WP-40) |
| Mount points (WP-10b) | `WorkspaceScreen`, `Header`, `PlanView` (WP-10b) | `View3D` (WP-11); `LayoutSwitcher` + `CompareView` (WP-42); `WarningsPanel` (WP-40); `panels/items/ItemsPanel.tsx` + `panels/library/LibraryPanel.tsx` (WP-30); `plan2d/dropItem.ts` — 2D drop for R-33, called by `PlanView` (WP-30); `detection/{DetectionDialog,ProposalReview,LowConfidenceChip}.tsx` + `detection/useDetectionSubscriptions.ts` (stale-proposal rule, A§7.10) (WP-21); `import/ImportPlanFlow.tsx` + `workspace/RecalibrateDialog.tsx` (WP-10c) |
| Menu/toolbar entries | `editor/actions/registry.ts` | "Detect walls" → `actions/detection.ts` (WP-21); "Import plan", "Recalibrate" → `actions/import.ts` (WP-10c) |
| 3D mount points (WP-11) | `SceneRoot`, `CameraRig` (WP-11) | `view3d/ModelItems.tsx` + `MissingModelBoxes.tsx` (WP-41) — WP-00's `ModelItems` stub re-exports WP-11's `view3d/ModelBoxesFallback.tsx` (plain W×D×H boxes), so WP-41 replaces only its own file; `interaction/{picking,floorDrag}.ts`, `controls/WalkRig.tsx` (WP-50); `interaction/dropItem.ts` (WP-30) |
| GLB entry points (WP-30 callers) | library panel, `PlacementInspector` (WP-30) | `import/glb/openGlbImport.ts` (`openGlbImport()`), `view3d/models/BoundsBadge.tsx` ("model bounds changed", A§7.9) (WP-41) |
| Shared download helper | — | `export/download.ts` — **WP-11** (first user: 3D PNG, Phase 2); WP-40 uses it |
| Raster worker | `workers/raster.worker.ts` (WP-10b) imports both handlers | `workers/rasterLoad.ts` (WP-10b); `workers/rasterPrepare.ts` (WP-10c; WP-00 stub) |
| Test hooks | `testing/hooks.ts` exposes `registerTestHook(name, fn)` | `testing/storeHooks.ts` (WP-10a: `getState`, `getDoc`, **`mutateDoc(label, recipe)`** = `store.execute(label, recipe)`, post-op validated, so E2E gates can change the document without another package's UI), `testing/planHooks.ts` (10b), `testing/view3dHooks.ts` (WP-11), `testing/perfHooks.ts` (WP-50) |
| Store selectors | `store/selectors.ts` signatures (WP-00) | implementations WP-10a; WP-11 consumes the signatures in parallel |

The equivalent alternative — per-package contribution folders collected with `import.meta.glob` (supported
by Vite 8 and Vitest 5) — is **not** used; explicit stubs are easier for agents to find.

### 7.1 Store shape

One zustand **vanilla** store (`createStore` + `subscribeWithSelector`), created per opened project and
exposed through React context (`useAppStore(selector)`) and as a plain object for renderers, the r3f scene and
workers' hosts. Global data (project list, library, app settings) lives in a second small store
(`globalStore`) that survives navigation.

```ts
export interface AppState {
  // ---- document (undoable) ----
  projectId: Id;
  doc: ProjectDoc;                    // committed; immutable (immer-frozen)
  docVersion: number;                 // +1 on every commit/undo/redo
  history: { past: HistoryStep[]; future: HistoryStep[] };
  gesture: Gesture | null;            // transient shared state (R-05e)

  // ---- files & derived handles (not undoable) ----
  plan: PlanFileDto | null;
  raster: RasterHandle | null;        // decoded bitmaps (A§7.6–7.7); null while loading / missing
  rasterStatus: 'none' | 'loading' | 'ready' | 'missing';
  modelAssets: Record<Id, ModelAssetDto>;   // from ProjectBundle.modelAssets; extended when a library model is
                                            // placed (GET /api/models?ids=…)

  // ---- session (not persisted) ----
  selection: Selection;
  tool: ToolId;
  toolOverlay: ToolOverlay | null;    // rubber bands, chain previews, marquee, measure
  hover: Hit | null;
  proposal: DetectionProposal | null; // R-17 proposal layer
  detectionUi: DetectionUiState;      // dialog/run status/progress
  toasts: Toast[];
  save: SaveState;
  modifiers: { alt: boolean; shift: boolean; space: boolean };

  // ---- view state (persisted, outside history) ----
  view: ViewState;
}

export type Selection =
  | { kind: 'none' }
  | { kind: 'structure'; wallIds: Id[]; openingIds: Id[] }   // Plan setup only
  | { kind: 'items'; placementIds: Id[] };                    // Furnish only

export type ToolId = 'select' | 'pan' | 'calibrate' | 'wall' | 'door' | 'window' | 'measure'
  | 'detect-region' | 'eyedropper';

// SaveState: see A§7.4

export interface RasterHandle {
  widthPx: number; heightPx: number;
  full: { kind: 'single'; bitmap: ImageBitmap }                      // default
      | { kind: 'tiles'; tileSize: number; tiles: { col: number; row: number; bitmap: ImageBitmap }[] }; // only if S1 requires
  overview: { bitmap: ImageBitmap; scale: number };   // scale = overview px per raster px
  texture: { bitmap: ImageBitmap; scale: number };    // 3D floor texture (≤ min(4096, GPU max))
}
export interface DetectionProposal {
  runId: Id | null; params: DetectionParams; result: Omit<DetectionResult, 'mask'>;
  maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null;
  geometry: WallGeometry;                             // computed once on arrival
  calibrationAtRun: Calibration;                      // the proposal is cleared if doc.calibration changes
  shownAnyway: boolean;                               // failed outcome displayed on request
}
export interface DetectionUiState {
  dialogOpen: boolean; status: 'idle' | 'running' | 'done';
  progress: { stage: StageName; fraction: number } | null;
  draftParams: DetectionParams; showMask: boolean; reviewIndex: number | null;   // low-confidence stepper
}
export interface Toast { id: string; kind: 'info' | 'warning' | 'error'; text: string;
  action?: { label: string; run(): void }; ttlMs: number }          // 6 s default (§5.5)
export type AppStoreApi = StoreApi<AppState & DocActions & SessionActions & ViewActions>;
// SessionActions: setTool, setSelection, setHover, setOverlay, setProposal, pushToast, dismissToast …
// ViewActions: setStep, setViewMode, setActiveLayout, setCamera2D, setCamera3D, setPlanHidden (persisted, A§7.4)
```

Actions (on the same store, implemented in the slices):

```ts
export interface DocActions {
  /** Run a domain op as ONE history step. Returns the op's report. */
  execute<R>(label: string, op: (d: ProjectDoc) => R, opts?: { mergeKey?: string }): R;
  undo(): void;
  redo(): void;
  beginGesture(g: GestureInit): void;
  updateGesture(op: (d: ProjectDoc) => void, meta?: Partial<GestureMeta>): void;
  commitGesture(): void;              // executes the latest op through history (one step)
  cancelGesture(): void;              // Esc: discard, no step
}
```

Key selectors (`store/selectors.ts`, all memoized on input identity):
- `selectRenderDoc(s) = s.gesture?.preview ?? s.doc` — **every view renders this**.
- `selectGeometry(s) = wallGeometryCached(renderDoc.walls, renderDoc.openings)`.
- `selectActivePlacements(s)` — placements of `view.activeLayoutId`, sorted by `sortIndex`.
- `selectWarnings(s)` — committed doc: `computeLayoutWarnings` (full pass, memoized); during an item gesture:
  committed warnings with the dragged items' entries replaced by `gesture.meta.warnings`.
- `selectCmPerPx(s)` — `cmPerPx(doc.calibration)` or `null`.

### 7.2 Undo/redo — immer patches (decision)

**Decision: patches, not a hand-written command pattern.** Ops are domain functions; the store wraps each call
in `produceWithPatches`. Inverse patches give undo for free, including cascades (wall delete → openings),
Accept (dozens of walls), recalibration (every layout) and layout delete. A command pattern would need an
inverse per command and would duplicate domain logic.

```ts
// store/history.ts (pure, unit-tested without React)
export interface HistoryStep {
  label: string;                    // 'Move wall', 'Accept detection', …
  patches: Patch[];
  inversePatches: Patch[];
  affectedLayoutIds: Id[];          // from patch paths: ['placements', id] → that placement's layoutId (before or after);
                                    // ['layouts', id] → id
  mergeKey: string | null;
  at: number;                       // ms timestamp
}
export const HISTORY_LIMIT = 200;   // ≥ 100 required
export const MERGE_WINDOW_MS = 1000;
export function pushStep(h: History, step: HistoryStep): History;   // clears future; merges if same mergeKey within window
export function undoStep(h: History, doc: ProjectDoc): { doc: ProjectDoc; history: History; step: HistoryStep } | null;
export function redoStep(h: History, doc: ProjectDoc): { doc: ProjectDoc; history: History; step: HistoryStep } | null;
export function layoutToActivate(step: HistoryStep, activeLayoutId: Id | null, doc: ProjectDoc): Id | null; // R-05b
```

Rules:
- Merge (R-05d): arrow nudges use `mergeKey = 'nudge:' + sortedIds.join(',')`; merging concatenates
  `patches` and prepends the new `inversePatches`. **Never merge** into a step after an undo or redo, or while
  `future` is non-empty. The 1 s window rolls from the last merged nudge.
- After undo/redo: prune `selection`, `hover` and `toolOverlay` references to ids still present; if
  `layoutToActivate` returns an id, set `view.activeLayoutId` (multi-layout steps switch only if the active one
  isn't affected).
- **Validation in dev/test builds** (`import.meta.env.DEV || import.meta.env.VITE_HVM_CHECKS === '1'`; the E2E
  build sets the latter): after every `execute`, `ProjectDocSchema.safeParse(next)`; on failure the step is
  rejected (state unchanged) and an error is thrown with the op label and the zod path. Production builds skip
  this (cost ≈ 10 ms on large docs).
- Undo/redo during a gesture first cancels the gesture.
- Ops that throw `DomainError` produce no step; the action shows a toast.
- No-op detection: an op producing zero patches produces no step.
- History is per store instance (= per opened project) and never persisted.

### 7.3 Gestures and live 2D/3D sync (R-05e, R-54)

```ts
export interface GestureInit {
  kind: 'item-drag' | 'item-rotate' | 'wall-endpoint' | 'wall-body' | 'opening-move' | 'opening-resize'
      | 'item-drop';                // drag from Items panel
  label: string;                    // history label on commit
  subjectIds: Id[];
}
export interface GestureMeta {
  snap: ItemSnapResult | DrawSnapTarget | null;  // highlighted edge/face
  clearances: Clearance[];                       // R-51 labels (rendered by the 2D view for any origin)
  warnings: Warning[];                           // dragged items only (≤ 4 ms)
  sourceView: '2d' | '3d';
}
export interface Gesture extends GestureInit { op: (d: ProjectDoc) => void; preview: ProjectDoc; meta: GestureMeta }
```

- `updateGesture(op)` computes `preview = produce(doc, op)` from the **committed** doc (not from the previous
  preview), so ops are absolute ("set poses to X"), never incremental. Immer structural sharing keeps this
  < 1 ms for the N-01 document.
- Gesture controllers live in `editor/gestures/*` and are **view-agnostic**: they take world-cm points, a
  tolerance in cm and modifiers. The 2D tool and the 3D floor-drag handler both feed them, which is how a drag
  started in 3D shows distance labels in 2D (R-51).
- At gesture start the controller builds a `CollisionWorld` excluding the dragged items (static part); each
  update runs `snapItem` → `checkPlacements(subjects)` → `measureClearances`, then `updateGesture`.
- Commit runs the final op through `execute` (one step, R-05d) and triggers autosave; Esc → `cancelGesture`.
- `updateGesture` catches `DomainError` (e.g. `DEGENERATE_WALL`, `OUT_OF_WORLD`) and **keeps the last valid
  preview**; commit uses the last valid op.
- **During a gesture**, document-mutating actions (Delete, Mod+D, arrows, undo/redo) are ignored, except that
  R / Shift+R during an item drag fold into the gesture (the op gains a rotation).
- **Wall chain (R-22):** each click commits its segment as **one step** (so 3D and autosave follow the chain);
  Esc drops only the rubber band; Enter/double-click ends the chain.
- **Drag warnings are symmetric:** during an item gesture, `selectWarnings` removes committed warnings whose
  `placementId` *or* `otherId` is a dragged item and adds `meta.warnings` mirrored onto both items, so a
  stationary item stops being red when the dragged item leaves it.
- Both renderers subscribe to `selectRenderDoc` (+ selection, overlay, meta) through
  `store.subscribe(selector, cb, { equalityFn })` and repaint on the next animation frame. **No React
  re-render on pointer move**; React only re-renders panels (inspector shows live values via the same selector,
  throttled to rAF).

### 7.4 Autosave and view-state persistence (R-02)

`store/autosave.ts` exports a class with injected `fetch`, timers and clock (unit-tested with fake timers):

```ts
export class AutosaveController {
  constructor(deps: { save(req: SaveDocRequest, signal: AbortSignal): Promise<SaveDocResponse>;
    getDoc(): ProjectDoc; getRev(): number; setRev(rev: number): void;
    onStatus(s: SaveState): void; now(): number; setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout });
  markDirty(): void;           // called on every docVersion change
  flushNow(): Promise<void>;   // used by visibilitychange 'hidden' and project close
  hasUnsaved(): boolean;       // drives beforeunload
  dispose(): void;
}
```

- **Trigger:** `docVersion` change (commit, undo, redo). Gesture previews never trigger saves.
- **Debounce:** 300 ms trailing, **max wait 1000 ms** (R-02: persisted within 1 s).
- **Single-flight:** at most one `PUT` in flight; changes during a flight schedule one follow-up save of the
  *latest* doc. Always sends the whole doc with `baseRev`.
- **Timeout:** each request aborts after 4 s ⇒ the indicator flips to `Not saved — retrying` within 5 s of a
  server death (R-02 AC).
- **Error taxonomy (normative):**

| Failure | Behaviour |
|---|---|
| Network error, timeout, 5xx (incl. the Vite proxy's 502/504 when the API is down) | status `retrying`; backoff 1 s, 2 s, 4 s, 8 s, then every 10 s, forever; edits accumulate in memory; success → `Saved` |
| 400 / 413 / 422 and **any other 4xx except 404** (e.g. 415, 421) (deterministic; a bug, since A§7.2 validates in dev) | **no auto-retry**; status `error` with a persistent toast "Changes can't be saved" + "Copy diagnostics" (op labels of the last 10 steps + zod issues); edits stay in memory; the next document change retries once |
| 404 (project deleted, e.g. in another tab) | status `error`, full-width banner "This project no longer exists" + link to Home; saving stops |

- **Leaving:** `beforeunload` → `preventDefault()` when `hasUnsaved()` (this is the real guard for tab
  close/reload; `fetch` with `keepalive` is capped at 64 KB, smaller than our documents, so `flushNow()` on
  `visibilitychange` is best effort only). **In-app navigation** away from the workspace goes through
  `store/navigationGuard.ts` (WP-10a; WP-03's router calls its `confirmLeave()` for links, programmatic
  navigation **and browser back/forward** (`popstate`)): if `hasUnsaved()`, `await flushNow()`; if that fails, a confirm dialog
  ("Leave without saving?") decides.
- **Conflicts (two tabs):** last write wins (§7). The server returns `overwroteNewer: true` when `baseRev` was
  stale; the client logs it (M10 Could: toast with Reload).
- **View state:** `viewSlice` debounces `PUT /view-state` at 1 s, fire-and-forget with one retry; no indicator.
  `AppSettings` (snapping, grid, split ratio) likewise via `PUT /api/settings`.

```ts
export interface SaveState { status: 'saved' | 'saving' | 'retrying' | 'error'; lastError: string | null;
  dirty: boolean; lastSavedAt: number | null; fatal: 'not-found' | null }
```

### 7.5 Tools, selection, keyboard

```ts
export interface PointerInput {
  world: Vec2;                  // world cm (raster px before calibration)
  screen: Vec2;                 // CSS px in the view
  button: 0 | 1 | 2;
  shift: boolean; alt: boolean; mod: boolean;
  cmPerScreenPx: number;
  view: '2d' | '3d';
}
export interface ToolContext {
  store: AppStoreApi;
  hitTest(world: Vec2, tolPx?: number): Hit | null;
  requestText(opts: { anchor: Vec2; initial: string; onCommit(v: string): void }): void;  // inline length entry
}
export interface Tool {
  id: ToolId;
  cursor(s: AppState): string;
  hint(s: AppState): string;                          // bottom-of-canvas hint (§5.2)
  onPointerDown?(i: PointerInput, c: ToolContext): void;
  onPointerMove?(i: PointerInput, c: ToolContext): void;
  onPointerUp?(i: PointerInput, c: ToolContext): void;
  onDoubleClick?(i: PointerInput, c: ToolContext): void;
  onHover?(i: PointerInput, c: ToolContext): void;      // no button pressed
  onKeyDown?(e: KeyboardEvent, c: ToolContext): boolean;   // true = consumed (modal capture)
  cancel?(c: ToolContext): boolean;                        // true = had something to cancel
  deactivate?(c: ToolContext): void;
}
export type ToolOverlay =
  | { kind: 'calibrate'; p1: Vec2 | null; cursor: Vec2 | null }
  | { kind: 'measure'; a: Vec2 | null; b: Vec2 | null; snapped: boolean }
  | { kind: 'wall-chain'; points: Vec2[]; cursor: Vec2 | null; snap: DrawSnapTarget | null; typed: string }
  | { kind: 'opening-preview'; wallId: Id; offsetCm: number; type: OpeningType }
  | { kind: 'marquee'; a: Vec2; b: Vec2 }
  | { kind: 'region'; a: Vec2; b: Vec2 };
```

- Each tool keeps its internal state machine as a discriminated union inside the tool object and mirrors what
  must be drawn into `toolOverlay`. Tools are plain objects → unit tests drive them with synthetic
  `PointerInput`s against a real store (no DOM).
- **Esc cascade:** active gesture → cancel; else `tool.cancel()`; else clear selection; else switch to Select.
- **Availability** (`editor/availability.ts`): pure function of (`doc.calibration`, `plan`, `view.step`,
  `walls count`) → per tool/action `{ enabled, reason }` implementing R-14, R-27 and step rules. The toolbar,
  shortcuts and menus all consult it.
- **Keyboard** (`editor/keyboard`): one `keydown` listener on `window`. Order: ignore if focus is in an input
  /textarea/contenteditable (except Esc → blur); then the **capture stack** (`pushCapture(handler)`: walk mode
  takes everything except Esc; an active wall chain takes digits, Backspace, Enter); then the active tool's
  `onKeyDown`; then the shortcut table (`shortcuts.ts`, §5.3) → `actions/registry.ts`. Mod = Meta on macOS,
  Ctrl elsewhere. `?` toggles `ShortcutOverlay` (generated from the same table; owner WP-10a).
- **Select tool:** `select.ts` hit-tests and dispatches to `selectStructure` (Plan setup: walls, openings,
  endpoint/opening handles, marquee) or `selectItems` (Furnish: items, rotation handle, marquee). Each owns its
  gestures.
- **Selection rules:** Plan setup selects walls/openings only; Furnish selects items only (R-27). Switching step
  clears selection.

### 7.6 2D editor rendering — Canvas2D (decision)

**Choice: Canvas2D with a hand-written immediate-mode renderer.**

| Option | 200 items + 8000 px image | Hit-testing | PNG export | Multiple instances | Verdict |
|---|---|---|---|---|---|
| SVG (React) | DOM churn on every drag frame; 8000 px `<image>` fine | DOM, but our walls/items need geometric tests anyway | Serialize SVG + embed raster → slow, size limits | OK | No |
| **Canvas2D** | Full redraw of 150 walls + 200 glyphs ≈ 1–3 ms; raster = one `drawImage` of a source rect | Pure geometry (`hit.ts`), testable in Node | Same draw code into an `OffscreenCanvas` | Trivial (renderer = class) | **Yes** |
| Konva | Retained scene graph duplicates the store; sync code | Built-in | Built-in | OK | Adds a second model |
| PixiJS | WebGL; fast | Built-in | `extract` | One context per instance; text/dash/arc styling clumsier | Overkill |
| Ortho three.js | Shares 3D code | Raycast | Render target | Context per pane; dashed lines, hatching, text labels painful | No |

Design:
- `PlanView` (React) hosts **two stacked canvases** — `raster` (plan image; repainted only when the camera,
  opacity or raster changes) and `scene` (everything else; repainted on any relevant store change) — plus a DOM
  overlay `div` for the inline length entry and hints. DPR-aware; `ResizeObserver` drives size.
- `PlanRenderer` (plain class, one per view instance: main view, compare A, compare B, export) owns a
  `Viewport` and paints a `PlanRenderInput` through an ordered layer list:

```ts
export interface PlanRenderInput {
  doc: ProjectDoc; geometry: WallGeometry; layoutId: Id | null;
  step: 'setup' | 'furnish'; selection: Selection; hover: Hit | null;
  warnings: ReadonlyMap<Id, Warning[]>; overlay: ToolOverlay | null; gestureMeta: GestureMeta | null;
  proposal: DetectionProposal | null; showMask: boolean;
  raster: RasterHandle | null; planOpacity: number; planHidden: boolean; cmPerPx: number | null;
  modelNames: ReadonlyMap<Id, string>;
  decor: { labels: boolean; legend: boolean; title: string | null; scaleBar: boolean } | null;  // export only
  diff: LayoutDiff | null;                                                                     // compare only
}
export interface RenderContext {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  vp: Viewport; input: PlanRenderInput; pxPerCssPx: number;
}
export interface Layer { id: string; target: 'raster' | 'scene'; draw(rc: RenderContext): void }
// plan2d/layers/index.ts — fixed order, created complete by WP-00 (see owners below)
```

| Layer (in order) | File | Owner |
|---|---|---|
| raster (incl. missing-plan hatched placeholder) | `layers/raster.ts` | WP-10b |
| grid (blank projects, Could) | `layers/grid.ts` | WP-10b |
| walls | `layers/walls.ts` | WP-20 |
| openings (doors: gap + leaf + arc; windows: gap + double line) | `layers/openings.ts` | WP-20 |
| suggestedOpenings (dashed; **never drawn when `decor` is set**, R-21 "not exported") | `layers/suggestedOpenings.ts` | WP-20 |
| proposal, mask | `layers/proposal.ts`, `layers/mask.ts` | WP-21 |
| items | `layers/items.ts` | WP-30 |
| diff | `layers/diff.ts` | WP-42 |
| selection, handles | `layers/selection.ts`, `layers/handles.ts` | WP-10b (framework) — structure handles drawn via `selectStructure` helpers (WP-20), item handles via `selectItems` helpers (WP-30) |
| overlays (calibrate, measure, chain, marquee, region) | `layers/overlays.ts` | WP-10b dispatches per `overlay.kind` to per-tool draw functions exported by each tool file |
| snapHighlight, dragLabels, exportDecor | `layers/snapHighlight.ts`, `layers/dragLabels.ts`, `layers/exportDecor.ts` | WP-40 |

```ts
// plan2d/viewport.ts — pure, unit-tested
export class Viewport {
  constructor(cam: Camera2D, widthCss: number, heightCss: number, cmPerPx: number /* 1 before calibration */);
  worldToScreen(p: Vec2): Vec2;  screenToWorld(p: Vec2): Vec2;
  cmPerScreenPx(): number;
  zoomAt(screen: Vec2, factor: number): Camera2D;   // clamps zoom to [0.05, 20] (R-28)
  panBy(dxCss: number, dyCss: number): Camera2D;
  fit(boundsWorld: { min: Vec2; max: Vec2 }, marginCss: number): Camera2D;
}
export function classifyWheel(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean }): 'zoom' | 'pan';
  // ctrlKey (pinch) → zoom; deltaMode ≠ 0 or (deltaX = 0 and integer |deltaY| ≥ 40) → mouse wheel → zoom; else pan
```

- **Raster at 8000 px:** the raster worker decodes off the main thread and transfers **one full-resolution
  `ImageBitmap`** plus an overview bitmap (≤ 2048 px) and a 3D texture bitmap (≤ min(4096, GPU max)). The raster
  layer draws the visible *source rectangle* of the full bitmap when `zoom ≥ 0.25`, else the overview (Chrome
  draws sub-rectangles of a large bitmap cheaply). **2048² tiles are added only if spike S1 shows Safari needs
  them**; `RasterHandle.full` already models both. No multi-level pyramid. Missing plan file → hatched
  placeholder of the raster size (§7).
- **Hit-testing** (`plan2d/hit.ts`) is pure: `hitTest(world, tolCm, input) → Hit | null` using domain
  geometry. Priority: handles (wall endpoints, opening ends, item rotation handle) → items (top-most by
  `sortIndex`) → openings → walls (point in piece/outline or within tolerance). Step filtering per R-27.

```ts
export type Hit =
  | { kind: 'wall-endpoint'; ref: EndRef } | { kind: 'wall'; wallId: Id }
  | { kind: 'opening'; openingId: Id; part: 'body' | 'start' | 'end' }
  | { kind: 'item'; placementId: Id } | { kind: 'item-rotate'; placementId: Id }
  | { kind: 'proposal-wall'; tempId: string };
```

- **Item glyphs** (`glyphs.ts`): top-down projection of `buildParts` (boxes → rects, cylinders → circles), drawn
  back-to-front by part top height, item colour × shade, plus outline, front tick (R-32), lock icon, red outline
  if warned, dimmed in Plan setup. Model items: rectangle + name.
- **Multiple instances** (§11.1): compare panes are two `PlanView`s with `layoutId` overrides and a shared camera
  in `session`; export creates a headless `PlanRenderer` on an `OffscreenCanvas`.

### 7.7 Plan import (R-06–R-08)

```
File dropped/picked
 └─ main: sniff(first 16 B) → readImageHeader(Blob-slice reader)   (cheap, no decode; walks JPEG segments)
     ├─ unsupported / mismatch  → inline error (§7)
     ├─ > 100 MB or > 150 MP    → reject with sizes shown
     ├─ PDF  → pdf.ts (main thread, pdf.js with its own worker): page 1 at min(300 DPI, 6000 px) on white
     │         → canvas.toBlob(PNG) raster + thumb; "Using page 1 of N"; PasswordException/0 pages → message
     └─ raster → raster.worker 'prepare': createImageBitmap(file, {imageOrientation:'from-image'})
               → if longest side > 8000 or EXIF ≠ 1: resize (createImageBitmap resize, quality 'high')
                 and encode PNG (OffscreenCanvas.convertToBlob); else reuse the original file as raster
               → thumb ≤ 400 px PNG
 └─ show immediately from the decoded bitmap (fit-to-view < 2 s) while uploading
 └─ POST /api/projects/:id/plan (multipart, field order: meta, original, raster?, thumb) → PlanFileDto → store.plan
 └─ raster.worker 'load' on project open; detection worker fetches rasterUrl itself
 (Home's empty-state drop zone creates the project, navigates, then hands the File to this flow — wiring: WP-10c)
```

```ts
// workers/raster.protocol.ts
export type ToRasterWorker =
  | { type: 'prepare'; reqId: number; file: Blob; reencode: boolean }
  | { type: 'load'; reqId: number; url: string; maxTextureSize: number;   // IMAGE_LIMITS.defaultMaxTextureSize
      tiled: boolean };                                                    // false unless S1 says otherwise
export type FromRasterWorker =
  | { type: 'prepared'; reqId: number; widthPx: number; heightPx: number; originalWidthPx: number;
      originalHeightPx: number; downscaled: boolean; rasterPng: Blob | null; thumbPng: Blob; preview: ImageBitmap }
  | { type: 'loaded'; reqId: number; widthPx: number; heightPx: number; full: RasterHandle['full'];
      overview: { bitmap: ImageBitmap; scale: number };
      texture: { bitmap: ImageBitmap; scale: number } }   // created with imageOrientation: 'flipY' (A§7.8)
  | { type: 'error'; reqId: number; code: 'decode-failed' | 'fetch-failed'; message: string };
// ImageBitmaps are transferred (postMessage transfer list), never copied.
```

pdf.js configuration (R-04): `GlobalWorkerOptions.workerSrc` from `pdfjs-dist/build/pdf.worker.min.mjs?url`
(bundled by Vite); `cMapUrl: '/vendor/pdfjs/cmaps/'`, `cMapPacked: true`,
`standardFontDataUrl: '/vendor/pdfjs/standard_fonts/'`, `wasmUrl: '/vendor/pdfjs/wasm/'`,
`iccUrl: '/vendor/pdfjs/iccs/'`, `isEvalSupported: false`. Verify the option names against the installed
`DocumentInitParameters` type. `scripts/copy-vendor.mjs` copies those folders plus
`three/examples/jsm/libs/draco/gltf/` into `public/vendor/` before `dev`/`build`.

### 7.8 3D view (R-53–R-58, R-64)

Scene graph (three.js Y-up, 1 unit = 1 m; plan (x, y) cm → (x/100, elev/100, y/100); rotation.y = −θ):

```
<Canvas frameloop="demand" shadows dpr={[1, 2]} gl={{ antialias: true }} camera={{ fov: 50, near: 0.05, far: 500 }}>
  <StoreBridge/>            subscribes to the store (renderDoc, selection, settings, gesture) → invalidate()
  <Lights/>                 hemisphereLight + directionalLight(castShadow, 2048² map, frustum fit to plan bounds)
  <Floor/>                  plane over the raster world extent; texture = raster.texture if settings.floorShowsPlan
                            (R-53 toggle) else floorColor
  <Walls/>                  ONE merged BufferGeometry from WallGeometry (rebuilt when walls/openings/cutaway change)
  <ProceduralItems/>        2 InstancedMeshes (unit box, unit cylinder) for all catalog/box parts
  <ModelItems/>             one normalized clone per model placement (shared geometry/material per asset)
  <MissingModelBoxes/>      hatched W×D×H boxes for missing model files (§7)
  <Selection3D/>            box outlines for selected items (layer UI)
  <CameraRig/>              OrbitRig (drei OrbitControls) | WalkRig (pointer lock)
</Canvas>
```

- **Wall mesh** (`view3d/geometry/wallsGeometry.ts`, pure three, Node-testable):
  `buildWallsGeometry(geo: WallGeometry, walls, opts: { cutawayHeightCm: number | null }): BufferGeometry`.
  Each `piece` polygon is extruded from 0 to wall height with a side quad for **every** edge of the piece
  (join caps included, so walls of different heights meet without holes) plus a top cap triangulated with
  `ShapeUtils.triangulateShape`; each **confirmed** cut adds the sill prism `[0, sill]` (windows) and lintel
  prism `[top, H]` — i.e. openings are holes (§2.1e) with no boolean CSG. Suggested openings are not holes.
  Cutaway (R-58): heights clamped to 100 cm. Rebuild cost for 150 walls ≈ 1–2 ms, only on structure change.
- **Procedural items:** for every placement with parts, each `Part` becomes one instance:
  `matrix = itemWorld(pose, elevation) × partLocal(center, size)`; `instanceColor = color × shade`, lerped to
  red for warned items (R-50). Capacity grows by doubling; matrices are updated imperatively from the store
  subscription (no React re-render per frame). ≈ 200 items × ~6 parts = 2 draw calls.
- **Floor texture orientation:** `ImageBitmap` textures ignore `texture.flipY`, so the raster worker creates the
  texture bitmap with `imageOrientation: 'flipY'` (alternatively flip the plane's UVs; pick one and test it with
  an asymmetric fixture).
- **Model items:** `models/cache.ts` loads each asset once → normalized **unit template** (fits a 1×1×1 m box
  per A§4.8) → per placement `template.clone()` (`SkeletonUtils.clone` for skinned) scaled by (W, H, D)/100.
  20 assets ≤ 500 k triangles total (N-01). Warned models get an emissive red tint via cloned materials.
- **Picking** (`interaction/picking.ts`): ray vs each placement's oriented W×D×H box (Furnish step only, items
  only — R-56). 200 ray–OBB tests ≪ 1 ms; no BVH, no triangle raycasts.
- **Dragging on the floor** (`interaction/floorDrag.ts`): pointerdown on an item disables OrbitControls, keeps
  the grab offset, intersects the ray with the plane `y = elevation/100`, converts to plan cm and feeds the
  shared `itemDrag` gesture (same snapping and warnings as 2D). Tolerance:
  `cmPerScreenPx = 2·dist·tan(fov/2)/viewportHeightPx·100` at the hit point.
- **Orbit** (R-55): drei `OrbitControls` (left = rotate, right/Shift = pan, wheel = zoom), `minDistance 0.5`,
  `maxPolarAngle` < π/2 to stay above the floor; presets Top/Iso/Fit in `cameraPresets.ts` (Top looks down −Y
  with screen-up = −Z, matching 2D).
- **Walk** (R-57): `WalkRig` — pointer lock (drei `PointerLockControls`), eye 1.65 m, WASD 1.4 m/s (Shift ×2),
  collision via `walkStep` with radius 25 cm against `walkBlockingSegments`. Pushes a keyboard capture.
  Pointer-lock denial → drag-to-look fallback. Esc restores the previous orbit camera.
- **Frame loop:** `frameloop="demand"`; invalidate on store changes and while controls move. Shadows: one
  directional light; shadow map updates only on invalidation.
- **WebGL loss** (§7): `webglcontextlost` → overlay "3D view unavailable" + Retry (remount Canvas).
- **3D PNG** (R-64, `export3d.ts`): render the current camera into a `WebGLRenderTarget` at 1×/2×/4× of the
  canvas size, capped by `MAX_RENDERBUFFER_SIZE`/`MAX_TEXTURE_SIZE` (cap shown), with `camera.layers` excluding
  the UI layer (selection, gizmos), `readRenderTargetPixels` → flip → canvas → PNG Blob → download.
- **Dev page:** `/dev/3d?fixture=n01` renders `@hvm/domain/testing` fixtures without a server (used by WP-11
  before the store exists and by the screenshot test).

### 7.9 GLB import pipeline (R-35–R-38)

Identical code for the preview and placements (`view3d/models/normalize.ts`):

```ts
export async function loadGltf(buf: ArrayBuffer): Promise<GLTF>;
  // pre-check: checkGltfJson(readGlbJson|JSON.parse) → reject external refs / KTX2 / unsupported required ext
  // GLTFLoader with DRACOLoader.setDecoderPath('/vendor/draco/') and setMeshoptDecoder(MeshoptDecoder)
  // (MeshoptDecoder imported from 'three/examples/jsm/libs/meshopt_decoder.module.js' → bundled)
export function prepareScene(gltf: GLTF): Group;                  // step 1: default scene, drop cameras & lights,
                                                                  // skeletons → bind pose (skeleton.pose())
export function orientedBox(root: Group, q: Quat): Box3Like;      // steps 2–3: precise Box3.setFromObject(…, true)
export function buildNormalized(root: Group, q: Quat, dims: { widthCm: number; depthCm: number; heightCm: number }): Group;
  // outer(scale) ← translate ← orientation ← scene, using domain normalizationTransform (steps 4–5)
export function countTriangles(root: Group): number;
```

At placement time the cache recomputes the oriented box with the same code and compares it with the stored
`orientedBBoxM`; a mismatch > 1 % (e.g. after a three.js bump) logs a warning and shows a small "model bounds
changed" badge in the inspector instead of silently re-scaling. Library model items whose asset isn't in
`modelAssets` yet are fetched with `GET /api/models?ids=…` before placing.

Dialog (`import/glb/GlbImportDialog.tsx`): its own small r3f canvas with `Grid` + "FRONT" arrow, rotate
buttons ±90° about X/Y/Z (`rotateOrientation`), bbox/triangle readout, W×D×H fields prefilled by `prefillDims`
with lock-proportions on, implausible-size warning, triangle warnings/rejections. Confirm → capture a
256 px thumbnail from the preview canvas → `POST /api/models` (file + meta + thumb) → asset + library item;
optional "Place now". Orientation is immutable afterwards (R-36).

### 7.10 Detection in the app (R-15–R-21)

Worker host (`detection/workerHost.ts`) and protocol (`detection/protocol.ts`):

```ts
export type ToDetectionWorker = {
  type: 'run'; runId: string;
  rasterUrl: string;                 // worker fetches + decodes itself (R-15, §11.1)
  cmPerPx: number;
  params: DetectionParams;
  existing: { walls: Wall[]; openings: Opening[] };   // for the additive filter (R-20)
  wantMask: boolean;
};
export type FromDetectionWorker =
  | { type: 'progress'; runId: string; stage: StageName; fraction: number }   // fraction of the whole run
  | { type: 'result'; runId: string; result: Omit<DetectionResult, 'mask'>;
      maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null }    // coloured RGBA built IN the worker
                                                                              // (16 MP → RGBA on main ≈ 30–80 ms); transferred
  | { type: 'error'; runId: string; reason: 'raster-unreadable' | 'internal'; message: string };

export class DetectionHost {
  constructor(opts: { createWorker: () => Worker; timeoutMs?: number /* 30_000 */ });   // injectable for tests
  run(req: Omit<ToDetectionWorker, 'type'>, onProgress: (p: { stage: StageName; fraction: number }) => void):
    { promise: Promise<DetectionRunOutcome>; cancel(): void };      // the promise NEVER rejects
}
export type DetectionRunOutcome =
  | { kind: 'done'; result: Omit<DetectionResult, 'mask'>; maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null }
  | { kind: 'cancelled' };
// worker 'error' messages, onerror/messageerror and timeouts all resolve to kind 'done' with a synthetic
// failed result (failureReason 'raster-unreadable' | 'crash' | 'timeout', suggestions incl. 'draw-manually').
```

- **Decode in the worker:** `fetch(rasterUrl)` → `createImageBitmap(blob)` → `OffscreenCanvas(roi.width,
  roi.height).drawImage(bitmap, -roi.x, -roi.y)` → `getImageData` (ROI only). The decoded bitmap is cached by
  URL inside the worker for re-runs.
- **Cancel** = `worker.terminate()` and lazily spawn a fresh worker. **Timeout** 30 s → terminate → result
  `failed / timeout`. `onerror`/`messageerror` → `failed / crash` ("Detection crashed on this image") and respawn.
  Nothing touches the document before Accept (§4.5).
- **Transferables:** only the mask preview bitmap is large; walls/openings are small JSON.
- **Stale proposals (A3, decided):** any change of `doc.calibration` (recalibration, or undo/redo of one) while a
  detection is running **cancels it**, and while a proposal exists **clears it**, with the toast "Detection
  proposal discarded because the scale changed". Wall edits while a proposal is pending are allowed: at Accept,
  `filterAgainstExisting(proposal, currentDoc)` is re-run on the main thread before `acceptDetection`.
- **Flow into review:**
  1. `DetectionDialog`: region (`detect-region` tool draws `overlay.region`), optional eyedropper samples
     (reads pixels from the full raster bitmap on the main thread via a 1×1 `OffscreenCanvas`, cheap), Advanced params.
  2. Run → `detectionUi.status = 'running'` with progress bar + Cancel; the UI stays interactive (no long tasks).
  3. Result → `POST /api/projects/:id/detection-runs` (diagnostics, best effort) → `proposal = { runId, result,
     shownAnyway: false, geometry }`, where `geometry = computeWallGeometry(proposal walls/openings)` is computed
     **once** on arrival (not per frame). Proposal layer: blue; < 0.5 orange dashed; dangling red dots; suggested
     openings dashed. Failed → mask preview, suggestions, "Draw
     walls manually", "Show anyway".
  4. **Accept** → re-filter against the current doc → `execute('Accept detection', d => acceptDetection(d,
     toAcceptInput(filtered, ids)))` — one undo step; proposal cleared; "Review N low-confidence walls" chip (Next/Prev selects + pans).
     **Re-run** replaces the proposal; **Discard** clears it.

### 7.11 Exports (R-63–R-66)

- `export/png2d.ts`: bounds = `planExportBounds`; size = bounds × px/cm (1/2/4), longest side capped at 8000
  (effective value shown); a headless `PlanRenderer` with `decor` (title "project — layout", 1 m scale bar,
  numbered legend from `legendNumbering`) on an `OffscreenCanvas` → `convertToBlob('image/png')`. Suggested
  openings and proposals are never drawn in exports (R-21).
- `export/csv.ts`: `itemsCsv(...)` → `Blob(['…'], {type: 'text/csv;charset=utf-8'})` (BOM included by domain).
- `export/download.ts`: `<a download>` with `exportFileName(...)`.

### 7.12 Compare (R-60)

`CompareView` replaces the canvas area: two `PlanView`s with `layoutId` A/B, shared camera, `diff` layer
(only-in-A red, only-in-B green, changed amber + ghost of the other pose) from `diffLayouts`, summary strip
(item count, warning count via `computeLayoutWarnings` per layout).

### 7.13 Test hooks

`testing/hooks.ts` installs a read-mostly `window.__hvm` in every build (local-only app; harmless) and exports
`registerTestHook(name, fn)`; each package registers from its own file (A§7.0): `getState()`, `getDoc()`,
`mutateDoc(label, recipe)` (WP-10a; the only mutating hook — E2E specs use it, or `PUT /doc` seeding, instead of
UI owned by a later package),
`worldToClient(view: 'plan' | 'compareA' | 'compareB', p: Vec2)`, `setCamera2D(cam)` (WP-10b),
`floorToClient(p: Vec2)`, `loseContext()` (WP-11), `frameStats()` (rAF deltas for N-01, WP-50). Playwright uses
these to click exact plan coordinates instead of guessing pixels.

---

## 8. `apps/server`

### 8.1 Structure

```
apps/server/src/
├─ nodeGuard.ts     dependency-free Node ≥ 24 check, imported first by main.ts and the dump script (A§1.4)
├─ main.ts          nodeGuard → reads env → dynamic import of app (better-sqlite3; message on failure, A§1.4) → buildApp() →
│                   listen({ host: '127.0.0.1', port })
├─ app.ts           buildApp(opts: AppOptions): Promise<FastifyInstance>   (tests use this + inject)
├─ config.ts        resolveConfig(env) → { dataDir, port, serveWeb, limits, logLevel }
├─ errors.ts        AppError, error handler, zod → VALIDATION_FAILED mapping
├─ db/              connection.ts (open + pragmas + quick_check) migrate.ts migrations/001_init.ts …
├─ repos/           projects.ts planFiles.ts library.ts models.ts detectionRuns.ts settings.ts  (sync, take `db`)
├─ storage/         files.ts (paths, atomic write, streaming sha256, safe names, delete)
├─ routes/          health.ts projects.ts plan.ts detection.ts library.ts models.ts settings.ts files.ts
├─ gc.ts            startup model-file GC + tmp cleanup + orphan logging
└─ scripts/dump-fixture.ts   dev-only: project → samples/plans/<name>.{json,raster.png} (§4.6)
```

```ts
export interface AppOptions {
  dataDir: string;
  serveWebDist?: string | null;       // apps/web/dist in `pnpm start` / e2e
  limits?: Partial<Limits>;           // tests shrink them
  logger?: boolean | { level: string };
}
export interface Limits { planOriginalBytes: number; planRasterBytes: number; thumbBytes: number;
  modelBytes: number; jsonBodyBytes: number }
export const DEFAULT_LIMITS: Limits = { planOriginalBytes: 100 * MiB, planRasterBytes: 250 * MiB,
  thumbBytes: 2 * MiB, modelBytes: 50 * MiB, jsonBodyBytes: 25 * MiB };
```

### 8.2 Storage decision: JSON document per project (+ normalized side tables)

The editable document (`ProjectDoc`: settings, calibration, walls, openings, layouts, placements) is stored as
**one JSON blob per project** in `projects.doc`. Everything with a lifecycle of its own is normalized: plan files,
library items, model assets, detection runs, app settings.

Why:
- The unit of change, undo and autosave is the whole project document (R-05a); one `UPDATE` is one atomic,
  transactional save (N-05) with no diffing or multi-table upsert code.
- Recalibration and layout duplication touch hundreds of rows at once; with a blob they're just a new document.
- Schema evolution of the document is pure TS (`migrateDoc`) with unit tests, instead of SQL migrations per
  entity.
- Size is small: the N-01 document ≈ 150 walls + 200 placements ≈ 120 KB; 10 layouts ≈ 1 MB. Sending it on
  localhost once per second at most is negligible; zod validation of 1 MB ≈ 10–20 ms.
- The only cross-document queries (model GC, library "used by N placements") use SQLite JSON1 `json_each` —
  verified working with better-sqlite3 13.2.0 (SQLite 3.54.1) on Node 24.

Cost accepted: no SQL-level querying of individual walls/placements (nothing needs it).

### 8.3 SQLite schema (migration `001_init`)

Connection pragmas: `journal_mode = WAL`, `synchronous = NORMAL`, `foreign_keys = ON`, `busy_timeout = 5000`.

```sql
CREATE TABLE schema_migrations (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  applied_at  TEXT    NOT NULL
);

CREATE TABLE projects (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,          -- bumped by doc save, rename, plan upload (not view state)
  doc                 TEXT NOT NULL CHECK (json_valid(doc)),
  doc_schema_version  INTEGER NOT NULL,
  rev                 INTEGER NOT NULL DEFAULT 1,
  view_state          TEXT CHECK (view_state IS NULL OR json_valid(view_state)),
  thumbnail_file      TEXT                     -- 'project-<id>.png' in thumbs/
);
CREATE INDEX projects_updated_at ON projects(updated_at DESC);

CREATE TABLE plan_files (
  id                  TEXT PRIMARY KEY,
  project_id          TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  original_name       TEXT NOT NULL,
  original_file       TEXT NOT NULL,           -- '<id>.<png|jpg|webp|pdf>' in plans/
  mime                TEXT NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp','application/pdf')),
  size_bytes          INTEGER NOT NULL,
  sha256              TEXT NOT NULL,
  raster_file         TEXT NOT NULL,           -- = original_file, or '<id>.raster.png'
  width_px            INTEGER NOT NULL,        -- working raster
  height_px           INTEGER NOT NULL,
  original_width_px   INTEGER NOT NULL,
  original_height_px  INTEGER NOT NULL,
  pdf_page_count      INTEGER,
  downscaled          INTEGER NOT NULL DEFAULT 0 CHECK (downscaled IN (0,1)),
  created_at          TEXT NOT NULL
);

CREATE TABLE detection_runs (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  params       TEXT NOT NULL CHECK (json_valid(params)),
  outcome      TEXT NOT NULL CHECK (outcome IN ('good','partial','failed')),
  coverage     REAL NOT NULL,
  duration_ms  INTEGER NOT NULL,
  wall_count   INTEGER NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX detection_runs_project ON detection_runs(project_id, created_at);

CREATE TABLE model_assets (
  id               TEXT PRIMARY KEY,
  original_name    TEXT NOT NULL,
  file             TEXT NOT NULL,              -- '<id>.<glb|gltf>' in models/
  format           TEXT NOT NULL CHECK (format IN ('glb','gltf')),
  size_bytes       INTEGER NOT NULL,
  sha256           TEXT NOT NULL,
  orientation      TEXT NOT NULL CHECK (json_valid(orientation)),        -- [x,y,z,w]
  oriented_bbox_m  TEXT NOT NULL CHECK (json_valid(oriented_bbox_m)),    -- {min:[…],max:[…]}
  triangle_count   INTEGER NOT NULL,
  thumbnail_file   TEXT,                       -- 'model-<id>.png' in thumbs/
  created_at       TEXT NOT NULL
);

CREATE TABLE library_items (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  kind            TEXT NOT NULL CHECK (kind IN ('catalog','box','model')),
  catalog_type    TEXT,
  model_asset_id  TEXT REFERENCES model_assets(id) ON DELETE RESTRICT,
  width_cm        REAL NOT NULL,
  depth_cm        REAL NOT NULL,
  height_cm       REAL NOT NULL,
  elevation_cm    REAL NOT NULL DEFAULT 0,
  color           TEXT NOT NULL,
  collides        INTEGER NOT NULL DEFAULT 1 CHECK (collides IN (0,1)),
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK ((kind = 'catalog') = (catalog_type IS NOT NULL)),
  CHECK ((kind = 'model')   = (model_asset_id IS NOT NULL))
);
CREATE INDEX library_items_name ON library_items(name COLLATE NOCASE);

CREATE TABLE app_settings (
  id    INTEGER PRIMARY KEY CHECK (id = 1),
  data  TEXT NOT NULL CHECK (json_valid(data))
);
```

Cross-document queries (repos):

```sql
-- library usage (R-34 manager warning)
SELECT COUNT(*) AS placements, COUNT(DISTINCT p.id) AS projects
FROM projects p, json_each(p.doc, '$.placements') pl
WHERE json_extract(pl.value, '$.libraryItemId') = :id;

-- startup GC: model assets referenced by any placement
SELECT DISTINCT json_extract(pl.value, '$.modelAssetId') AS asset_id
FROM projects p, json_each(p.doc, '$.placements') pl
WHERE asset_id IS NOT NULL;
```

### 8.4 Migrations

- `db/migrations/NNN_name.ts` export `{ id: number; name: string; up(db: Database): void }` (SQL via `db.exec`,
  or TS for data changes, e.g. running `migrateDoc` over all `projects.doc` when the doc schema version bumps).
  `db/migrations/index.ts` lists them in order.
- `migrate(db, dbPath)` on startup: read applied ids; if any pending **and the DB existed before**, first
  `db.backup('<dbPath>.bak-<timestamp>')`; run each pending migration in its own transaction and record it.
- Failure or `PRAGMA quick_check` ≠ `ok` → print `Database error at <absolute path>: <message>` and
  `process.exit(1)`; never delete or recreate (§7).
- Missing DB → created fresh; if `plans/` or `models/` contain files, log "N orphan files left untouched".
- Documents are also migrated lazily on read (`migrateDoc`) and written back on the next save.

### 8.5 Data directory and file layout

`HVM_DATA_DIR` or `<repo root>/data` (resolved from `import.meta.dirname`, not the cwd). Created on first run.

```
data/
├─ app.db  app.db-wal  app.db-shm  app.db.bak-<ts>
├─ plans/   <planId>.<png|jpg|webp|pdf>    original, untouched (R-06)
│           <planId>.raster.png            generated working raster (PDF, > 8000 px, EXIF-rotated)
├─ models/  <assetId>.<glb|gltf>           as uploaded (R-03)
├─ thumbs/  project-<projectId>.png  model-<assetId>.png
└─ tmp/     in-flight uploads (*.part), emptied at startup
```

- **Atomic writes (N-05):** stream upload → `tmp/<uuid>.part` while hashing SHA-256 and counting bytes → on
  success `fs.rename` into place → *then* insert the row in a transaction. If the insert fails, unlink the file.
- **Deletes:** project delete removes rows in one transaction (cascade), then unlinks the plan files and the
  thumbnail (best effort; failures logged).
- **Model GC:** at startup only (R-05a): delete `model_assets` rows (and files) referenced by neither
  `library_items` nor any document placement.
- **Serving:** `GET /api/files/:bucket/:file` where bucket ∈ {plans, models, thumbs} and file matches
  `^[0-9a-f-]{36}(\.raster)?\.(png|jpg|webp|pdf|glb|gltf)$|^(project|model)-[0-9a-f-]{36}\.png$`
  (no traversal possible). `Cache-Control: private, max-age=31536000, immutable` (file names are content-stable
  ids), correct `Content-Type`.

### 8.6 Upload limits and validation

| Upload | Field | Limit | Server checks |
|---|---|---|---|
| Plan original | `original` | 100 MB | magic bytes ∈ png/jpeg/webp/pdf and consistent with extension; image header parses; ≤ 150 MP |
| Plan raster | `raster` (required for PDF / reencode) | 250 MB | PNG magic; header dims = meta dims; longest side ≤ 8000 |
| Thumbnail | `thumb` | 2 MB | PNG; longest side ≤ 400 (project) / 512 (model) |
| Model | `file` | 50 MB | GLB header (magic, version 2, length) or glTF JSON; `checkGltfJson` (no external refs, no KTX2/unsupported required extensions) |
| JSON bodies | — | 25 MB | zod |

**Field order:** clients send the `meta` JSON field **first**, then files, so the server validates meta before
streaming any file to disk (`meta` missing or after a file → 400). Exceeding a multipart limit → 413
`PAYLOAD_TOO_LARGE`; tmp file deleted. Full GLB parsing (corrupt meshes,
triangle count) happens in the browser before upload; the server repeats only structural checks.

### 8.7 REST API

All JSON; errors per A§8.8. `:id` params are UUIDs (validated).

| Method & path | Request | Response | Notes |
|---|---|---|---|
| `GET /api/health` | — | `{ ok: true, version: string, dataDir: string }` | used by e2e/webServer |
| `GET /api/projects` | — | `{ projects: ProjectSummary[] }` | sorted by `updatedAt` desc |
| `POST /api/projects` | `{ name: string }` | 201 `ProjectBundle` | creates doc with "Layout 1" (R-01) |
| `GET /api/projects/:id` | — | `ProjectBundle` | doc migrated on read; `modelAssets` = assets referenced by its placements |
| `PATCH /api/projects/:id` | `{ name: string }` | `ProjectSummary` | rename |
| `DELETE /api/projects/:id` | — | 204 | rows + plan files + thumbnail |
| `PUT /api/projects/:id/doc` | `SaveDocRequest` | `SaveDocResponse` | always writes (last write wins); `rev+1`; `overwroteNewer = baseRev ≠ current`; 404 if the project is gone (client: A§7.4) |
| `PUT /api/projects/:id/view-state` | `{ viewState: ViewState }` | 204 | does not bump `updated_at` |
| `POST /api/projects/:id/plan` | multipart: `original`, `raster?`, `thumb`, `meta` (JSON `PlanUploadMeta`) | 201 `PlanFileDto` | 409 `CONFLICT` if a plan exists (replacing is out of scope §9) |
| `POST /api/projects/:id/detection-runs` | `DetectionRunInput` | 201 `{ id: Id }` | diagnostics |
| `GET /api/library` | `?q=&kind=` | `{ items: LibraryItemDto[] }` | |
| `POST /api/library` | `LibraryItemInput` (= `ItemSpec`) | 201 `LibraryItemDto` | "Save to library" from any placement (R-34): catalog, box, or model with an **existing** `modelAssetId` (404 if the asset is unknown) |
| `PATCH /api/library/:id` | `Partial<ItemSpec>` (not kind/model) | `LibraryItemDto` | |
| `DELETE /api/library/:id` | — | 204 | asset stays until startup GC |
| `GET /api/library/:id/usage` | — | `{ placements: number, projects: number }` | |
| `POST /api/models` | multipart: `file`, `thumb?`, `meta` (JSON `ModelImportMeta`) | 201 `{ asset: ModelAssetDto, libraryItem: LibraryItemDto }` | one transaction |
| `GET /api/models/:id` | — | `ModelAssetDto` | |
| `GET /api/models?ids=a,b,…` | — | `{ assets: ModelAssetDto[] }` | unknown ids omitted; ≤ 200 ids |
| `GET /api/settings` | — | `AppSettings` | defaults if unset |
| `PUT /api/settings` | `AppSettings` | `AppSettings` | |
| `GET /api/files/:bucket/:file` | — | bytes | A§8.5 |

**Thumbnails.** `LibraryItemDto.thumbnailUrl`: catalog/box → `null` (the UI draws the 2D glyph from
`buildParts`); model → `/api/files/thumbs/model-<assetId>.png` (uploaded with `POST /api/models`). Project
thumbnails come with the plan upload.

In `serveWebDist` mode, `@fastify/static` serves `apps/web/dist` with SPA fallback (`/p/*`, `/dev/*` →
`index.html`).

### 8.8 Error model and hardening

```ts
export class AppError extends Error {
  constructor(public status: number, public code: ApiErrorCode, message: string, public details?: unknown) { super(message) }
}
// setErrorHandler: AppError → { error: { code, message, details } } with its status;
// ZodError → 400 VALIDATION_FAILED with details = issues (path + message);
// Fastify FST_REQ_FILE_TOO_LARGE / body limit → 413 PAYLOAD_TOO_LARGE;
// unknown → 500 INTERNAL (message logged, generic text returned).
```

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | zod failure, bad params |
| 404 | `NOT_FOUND` | unknown id/file |
| 409 | `CONFLICT` | plan already present |
| 413 | `PAYLOAD_TOO_LARGE` | limits |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | magic bytes not accepted |
| 422 | `FILE_INVALID` | corrupt header, > 150 MP, external glTF refs (`details.reason`), unsupported extension (`details.extension`) |
| 421 | `FORBIDDEN_HOST` | `Host` header hostname is not `127.0.0.1` or `localhost` (DNS-rebinding guard; cheap) |
| 500 | `INTERNAL` | anything else |

The server listens on **127.0.0.1 only** (R-04) and sends no CORS headers (same origin via the Vite proxy or
static serving).

---

## 9. Testing strategy

### 9.1 Layout and runners

- Root `vitest.config.ts`: `test.projects = ['packages/*/vitest.config.ts', 'apps/*/vitest.config.ts']`
  (verified with Vitest 5.1 + workspace TS-source packages on Node 24).
- Projects: `domain`, `detection`, `shared`, `server` (all `environment: 'node'`; the server keeps Vitest's
  default `forks` pool, which is safest with the native module) and `web` (`environment: 'node'` by default;
  component files `*.dom.test.tsx` start with the docblock `// @vitest-environment jsdom`).
- File naming: `*.test.ts` (examples), `*.prop.test.ts` (fast-check), `*.dom.test.tsx` (components),
  `*.int.test.ts` (server inject). Tests live in each package's `test/` mirroring `src/`.
- fast-check: default 100 runs; `FC_RUNS=1000 pnpm test` for deep runs; failures print the seed — paste it into
  `fc.assert(..., { seed, path })` to reproduce.

### 9.2 Unit and property tests per package

| Package / module | Example tests (E) | Property tests (P) |
|---|---|---|
| domain/geom | segment intersection incl. parallel; OBB SAT depth on known cases | SAT depth symmetric; translation-invariant |
| domain/walls topology | 0.5 cm vs 0.6 cm join tolerance; tee vs node precedence; X node of 4 | — |
| domain/walls solids | `WallNode.point` = first member; degenerate (band consumed) wall → `degenerate: true`, finite; L of 12/12 and 12/25 cm → exact mitre points; T trims to host face; free square caps; collinear butt; 10° acute clamp; window → 3 pieces of faces with z-ranges; clear length uses the largest half-thickness | random 2–4-wall nodes (angles ≥ 15° apart, t ∈ [5, 50]) **plus** short walls (< neighbour thickness), shallow tees, collinear unequal-thickness nodes: shared cap corners coincide (≤ 1e-6), overlap ≤ 0.01 cm² by sampling, non-degenerate pieces positive area, **every blocker convex with positive area, every number finite**; random openings → cuts inside clear span |
| domain/walls edit | §2.1d: endpoint drag stretches neighbours; Alt detaches; tee re-projection and break; typed length keeps a; `moveWalls` with a T-attached own end; length 0 / endpoint onto its other end → `DEGENERATE_WALL` (a zero-length chain click never reaches an op: the wall tool ignores it, A§9.2 *web/tools*; if it did, `addWalls` drops it — tested in *domain/ops*) | after any edit sequence, joined endpoints stay exactly equal |
| domain/ops — structure (A2, WP-06) | `addWalls` drops < 1 cm walls into `droppedWallIds` (incl. a zero-length chain segment); `placeOpening` `NO_ROOM` | **random op sequences over WP-06's own ops only** (add/move/split/delete walls, place/update/delete openings, `acceptDetection`, `updateSettings`, degenerate inputs) over fixture docs: `assertDocInvariants` (`ProjectDocSchema.parse` succeeds, `computeWallGeometry` finite) after every step |
| domain/ops — items & layouts (A2, WP-08) | — | same invariant over random sequences of WP-08's ops (place/move/rotate/resize/duplicate/delete items, layout add/duplicate/rename/delete) in WP-08's own test file |
| domain/openings | R-24 clamping; ≥ 5 cm gap; R-25 shrink/delete < 30 cm; swing/hinge geometry for the §2.1c example | after `refitOpenings` every opening is inside the clear span |
| domain/calibration (WP-10c) | R-11 AC (500 cm over 600 px); R-12 warnings; R-13 rule incl. thickness clamp + toast report; % label; **rescale deleting tiny walls (reported) and refusing `OUT_OF_WORLD`** | `rescale(k)` then `rescale(1/k)` ≈ identity w/o clamping; heights/W×D×H never change; all layouts scaled; **extreme k** (1e-3 … 1e3) → `assertDocInvariants` or `OUT_OF_WORLD`, never invalid; **one mixed all-ops sequence test** (structure + items/layouts + rescale arbitraries), the last package that provides domain ops |
| domain/items | each catalog default builds; bed mattress top at 0.5·H | **R-30**: every type at min (10×10×1), default, max: every part has positive size and lies within the W×D×H box |
| domain/glb | X/Y/Z buttons from identity give expected quaternions; prefill implausible rule; flat model (zero Y extent) → finite scale | closure: any button sequence stays in `ORIENTATIONS` (24 unique); normalized box is exactly W×H×D, centred, min y = 0 |
| domain/arrange | R-42 sofa 3 cm from wall → flush & parallel; corner snaps both axes; penetration ≤ tol pulled out; Alt off; R-46 flush contact ≠ collision; R-47 window frees above sill; R-48 sector overlap; R-51 rays | snapped edge gap = 0 and Δangle = 0; collisions symmetric; far apart ⇒ none; `checkPlacements` equals the full pass restricted to subjects |
| domain/layouts | diff after duplicate = all unchanged; **deleted middle layout** (A→B→C, delete B, diff A/C) | — |
| domain/export | CSV header/BOM/CRLF; R-66 names; bounds + 50 cm | CSV parse(round-trip) preserves names with commas, quotes, newlines, unicode |
| domain/units | `'1.6m'`, `'1,6 m'`, `'abc'` | — |
| domain/model | `createDefaultDoc` has one layout; `migrateDoc` identity v1; rejects v2 | — |
| detection/morph | EDT vs brute force on 32×32; open/close on known shapes | random masks: `erode ⊆ mask ⊆ dilate`; EDT equals brute force |
| detection/stages | Otsu on bimodal; Sauvola on light fill; hatch closing; top-hat keeps a wall touching a shaded square (R2-2a); skeleton of a bar is 1-px; RDP; bridging 90 cm gap → suggestion; join at 10 cm; outcome classes on crafted cases | skeleton thinness/connectivity per component |
| detection/pipeline | 3 synthetic plans (`clean-filled` seeds) pass the A§9.4 **per-plan floors** (not failed, recall ≥ 0.80, FP ≤ 0.20; fast smoke in `pnpm test`); garbage image → `failed`, never throws | — |
| detection/additive | R-20: existing wall suppresses duplicate; an endpoint **10 cm** from an existing endpoint / centre-line is joined exactly (node / tee); existing walls unchanged | — |
| detection/bench metrics | hand-made cases: missing wall, extra wall, 6 cm offset, 11° skew, joined vs unjoined corner, X node (4 corners), collinear continuation (0 corners), opening IoU | — |
| shared | sniff each format; header dims incl. EXIF 6 swap; external-ref glTF rejected; schema ↔ type equality (compile-time) | — |
| web/store | history push/merge/limit; no merge after undo; `layoutToActivate` (R-05b incl. multi-layout); gesture preview/commit/cancel = one/zero steps; **for every gesture kind, preview after the last update equals the committed result**; `updateGesture` keeps last valid preview on `DomainError`; selection/hover/overlay pruning after undo; dev validation rejects an op that writes NaN | random op sequences: undo all → original doc; redo all → final doc |
| web/autosave | debounce/max-wait 1 s; single-flight; `retrying` within 5 s on timeout and on 502/504 (fake timers); backoff; 400/422 → `error`, no auto-retry, retry on next change; 404 → `not-found`, stops; `hasUnsaved`; navigation guard | — |
| web/detection host | fake worker factory: progress, result, cancel → `cancelled`, timeout → failed/timeout, crash → failed/crash then the next run works on a fresh worker, worker `error` message → failed/raster-unreadable; calibration change clears the proposal | — |
| web/plan2d | viewport round-trip; zoom clamp; `classifyWheel`; hit priority | `screenToWorld(worldToScreen(p)) ≈ p` |
| web/tools | calibrate (2 clicks → length prompt → `setCalibration`); wall chain (Enter/dbl-click/Esc, typed length; a click on the current chain point — zero length — is ignored without calling an op); measure | — |
| web/view3d (node) | `buildWallsGeometry`: hole for confirmed door, none for suggested; join-cap side quads present for walls of different heights; cutaway height; instance matrices from parts match §2 mapping (front +z); `normalize` on a synthetic Z-up group | — |

### 9.3 Component tests (Testing Library + jsdom, sparingly)

Only where logic lives in components: `NumberField`/`LengthField` (R-29: red outline, no commit on invalid,
Esc reverts, `m` suffix), `Toolbar` gating tooltips (R-14), `SaveIndicator` texts, `DetectionDialog` default path
vs Advanced, `LibraryManager` delete warning text, `GlbImportDialog` lock-proportions math (with the 3D preview
mocked). Canvas/WebGL rendering is covered by Playwright, not jsdom.

### 9.4 Detection accuracy harness (R-18, R-19, R-67, R-68)

`pnpm bench` → `tsx packages/detection/tools/bench.ts [--set gated|timing|noisy|report|real|all] [--json out.json]`.

**Fixtures.** Synthetic sets are generated in memory from fixed seeds (`GATED_SET` incl. `TIMING_SET`,
`NOISY_SET`, `REPORT_SET`; noisy ones get the JPEG q=60 round trip from `tools/jpeg.ts`). Real plans: every
`samples/plans/*.json` (validated with the zod `GroundTruthFile` schema) + its `<name>.raster.png`. **Currently
no real plans exist (user decision)**; the mechanism stays so they can be added later (A§5.4 README).

**Run.** `runDetection` with default params and the fixture's ROI, calibration and colour samples.

**Metrics (normative; `src/bench/metrics.ts`, unit-tested on hand-made cases, A§9.2).**
- *Sampling.* GT and detected centre-lines are sampled every 2 cm, both ends included; each sample carries
  2 cm of length (end samples their actual share).
- *Match rule.* A GT sample `s` on GT wall `g` **matches** detected wall `d` iff
  `dist(s, segment d) ≤ max(5 cm, t_g / 2)` **and** the undirected angle between `g` and `d` is ≤ 10°. The sample's
  matched wall is the nearest such `d`.
- *Recall* = matched GT sample length ÷ GT length.
- *False-positive length (FP)* = length of detected samples that match no GT wall under the same rule (distance
  ≤ `max(5 cm, t_g/2)` of that GT wall's centre-line **and** ≤ 10°) ÷ detected length.
- *Thickness-OK* = share of matched GT length where `|t_d − t_g| ≤ max(3 cm, 0.3·t_g)` (`d` = the sample's matched
  wall). Gating at 90 % of matched length is the accepted reading of R-18's thickness bullet.
- *Corners.* At every GT node or tee, each angularly adjacent pair of member walls meeting at **≥ 30°** is one
  corner (collinear continuations don't count; an X node yields 4; a tee yields 2). A corner is **joined** iff the
  detected walls matched by the GT samples nearest the corner on both walls exist, are **distinct**, and are
  connected by a node or tee of `buildTopology(detected walls)` located within `max(15 cm, t_max)` of the GT
  corner.
- *Opening recall* (reported only) = GT openings for which a suggested opening on the matched wall has interval
  IoU ≥ 0.5, intervals being `offsetCm ± widthCm/2` (centre convention, A§5).
- *Time* = wall-clock of `runDetection`; for timing fixtures the median of 3 runs.

**Gates** (`src/bench/thresholds.ts`; initial values — tune them, but keep gating):

| Set | Gate | Thresholds |
|---|---|---|
| Synthetic clean (`clean-filled`, `clean-hatched-fine`, `shaded-touching`) — R-18 | **hard** | **Aggregate** (micro-averaged: length-weighted; corners count-weighted): recall ≥ 0.90, FP ≤ 0.10, thickness-OK ≥ 0.90, corners ≥ 0.85. **And per plan:** outcome ≠ failed, recall ≥ 0.80, FP ≤ 0.20. Both levels printed. |
| `TIMING_SET` (≥ 2 plans at the 4000 px working cap) — R-18/N-03 | **hard** | median of 3 runs ≤ 5 s × `HVM_BENCH_TIME_FACTOR` (default 1) |
| Synthetic noisy — R-19 | **hard on behaviour** | no throw; ≤ 10 s × factor (the at-cap noisy fixture included); `failed` ⇒ `suggestions` non-empty and contains `draw-manually`. Recall printed (target ≥ 0.6 when not failed), not gated |
| Synthetic outlined / coarse-hatched / light-fill — R-68 | report only | printed |
| Real `samples/plans/` — R-67 | **soft (user decision)** | metrics printed per plan with the R-67 targets (not failed; `clean`: recall ≥ 0.80, FP ≤ 0.15) marked PASS/MISS; never fails the run. No plans → prints `real-plan gate: SOFT (no samples)`. Plans tagged `outlined`/`hatched-coarse` print "R-68 would be promoted to Must — tell the coordinator". Making the real gate hard is a one-line flag in `thresholds.ts` (`REAL_GATE: 'soft' \| 'hard'`) for when the user supplies plans. |

**Output.** A console table per fixture (both levels) + aggregate, written to
`packages/detection/bench-results/latest.json`; exit code 1 on any hard-gate failure. The `pnpm test` smoke
(3 small clean plans, per-plan floors only) guards against regressions between bench runs.

### 9.5 Server integration tests

`apps/server/test/*.int.test.ts`: each file creates `fs.mkdtempSync(os.tmpdir() + '/hvm-')`, calls
`buildApp({ dataDir, limits: small })`, uses `app.inject` (multipart bodies built with `FormData` +
`Response(formData).arrayBuffer()` and its content-type), and removes the dir in `afterAll`.
Cases: project CRUD + default layout + list order; doc PUT validation (400 with path), `rev` increments,
`overwroteNewer`; delete removes plan files; plan upload PNG (original as raster), PDF (+raster required),
wrong magic (415), > limit (413, no tmp leftovers), 150 MP header (422), second upload (409); model upload GLB,
.gltf with external URI (422 `external-refs`), KTX2 (422 with extension); library CRUD incl. `kind: 'model'` with existing / unknown asset + usage count from documents;
`GET /api/projects/:id` includes referenced `modelAssets`; `GET /api/models?ids=`; `PUT /doc` on a deleted project → 404;
meta-after-file multipart → 400; GC at startup deletes unreferenced assets only; migrations fresh/idempotent/backup; failing migration
→ `buildApp` rejects and the DB file is untouched; corrupt DB file → refuses; Host-header guard; file route
rejects traversal names.

### 9.6 Playwright E2E

- `playwright.config.ts`: `webServer` = `pnpm --filter @hvm/server start:e2e` with
  `HVM_PORT=5199 HVM_SERVE_WEB=1 HVM_DATA_DIR=<mkdtemp>`; `baseURL http://127.0.0.1:5199`; `workers: 2`;
  `retries: 0` globally; WebGL-dependent specs (`m4-*`, `m8-*`) opt in with
  `test.describe.configure({ retries: 1 })`; traces on first failure. Projects: `chromium` (Must), `webkit` +
  `firefox` (only `@smoke`), `chromium-gpu` (headed, real GPU, only `@perf`). The E2E web build sets
  `VITE_HVM_CHECKS=1` (post-op document validation, A§7.2).
- `e2e/support/test.ts` extends `test` with an **auto fixture that fails the test on any request to a host other
  than `127.0.0.1`/`localhost`** (R-04), registered at **context** level (`context.on('request')` plus
  `context.route('**/*')` as the enforcing net) so requests from dedicated workers are covered too. WP-00 proves
  it once with a planted worker `fetch('https://example.com')` that must fail the test, then removes the plant.
  It also collects console errors.
- **Isolation:** tests create their own projects (unique names); with `workers: 2` the project list and the global
  library are shared, so specs never assert emptiness or absolute counts of global entities — only the presence
  of their own.

| Spec (milestone) | Scenario |
|---|---|
| `m0-project-crud` | create, rename, delete (dialog names project), reload persists, Layout 1 exists |
| `m1-import-calibrate` | drop PNG fixture → fit-to-view; calibrate 500 cm/600 px line via `__hvm.worldToClient`; measure reads 500 ± 1; status bar `1 px = …` |
| `m1-import-pdf` | 2-page PDF → "Using page 1 of 2" |
| `m1-import-errors` (unhappy) | text file renamed `.png` → unsupported; truncated PNG → "couldn't be read"; 20000×20000 header → rejected with size; nothing stored |
| `m1-autosave` | change → **wait for `Saved`** (≤ 1.4 s) → reload shows it; `page.route('/api/**', abort)` → "Not saved — retrying" within 5 s → unroute → "Saved" and data persisted; leave-page prompt when dirty; project deleted via API meanwhile → "This project no longer exists" (404) |
| `m1-unhappy-load` | server unreachable on load (route `/api/**` abort before navigation) → full-page message + Retry; plan file deleted from the temp data dir → hatched placeholder, walls (seeded via `PUT /doc`) still render and the wall tool is enabled |
| `m2-trace-apartment` | draw 4-wall room + partition, door + window, undo/redo, recalibrate (walls scale), inspector length; **UI round trips moved here from m4:** drag a wall endpoint in 2D → 3D updates; toggle the floor in the Project settings inspector → 3D floor changes |
| `m3-detect` | synthetic clean plan → detect → Accept → walls exist (one undo step); Discard; Cancel; longtask observer: no task > 50 ms during the run; confirm a suggested opening as window and dismiss another (R-21) |
| `m3-detect-failed` | noise image → Failed: mask preview, suggestions, "Draw walls manually" switches to the wall tool |
| `m4-split-sync` + `m4-3d-screenshot` | **without any WP-20 UI:** doc seeded via `PUT /doc`; a wall moved with `__hvm.mutateDoc('Move wall', d => …)` → 3D updates; floor toggled with `__hvm.mutateDoc(…, d => { d.settings.floorShowsPlan = false })` → solid colour and back; `/dev/3d?fixture=apartment` screenshot vs baseline (`maxDiffPixelRatio 0.02`); 3D PNG download name; `__hvm.loseContext()` → "3D view unavailable" → Retry restores |
| `m2-plan-screenshot` | `fixtureDoc.apartment()` loaded via API → 2D screenshot vs baseline (joins, door arcs, window lines) |
| `m5-furnish` | sofa from catalog 210×95×85, custom box, rotate R, duplicate, save to library, use in another project; `?` shows the shortcut overlay |
| `m6-arrange-export` | sofa snaps flush, drag labels visible in 2D, collision red outline, measure walkway, 2D PNG + CSV downloads (CSV parsed and checked) |
| `m7-glb` | Y-up, Z-up (fix orientation), mm-scaled (warning), Draco, meshopt, multi-mesh, skinned import & place; resized model placement → Save to library → place again; corrupt, external refs, KTX2 rejected; missing file → placeholder |
| `m8-3d-drag` | drag item in 3D (via `__hvm.floorToClient`) → snaps, 2D shows labels; walk mode toggles |
| `m9-compare` | duplicate layout, move/delete/add, compare colours and summary |
| `m10-journey` | the Must-only §1.1 journey end to end |
| `perf-drag @perf` | N-01 fixture, scripted 5 s drag, p95 frame time ≤ 20 ms from `__hvm.frameStats()` (manual, user's machine) |
| `smoke @smoke` | Home → open fixture project → 2D + 3D render (WebKit, Firefox) |

### 9.7 Test data fixtures

| Fixture | Location | Produced by |
|---|---|---|
| Domain documents | `packages/domain/src/testing/` | hand-written builders (A§4.12) |
| Synthetic plans | in memory; optional dump to `packages/detection/fixtures/synthetic/` (git-ignored) | `@hvm/detection/synth` |
| E2E plan images | `e2e/fixtures/files/plan-clean.png` (+ `.json` truth with a 600 px / 500 cm wall), `plan-noise.png` (Failed path) | `e2e/fixtures/make-plans.ts` (generator, committed output) |
| PDF | `e2e/fixtures/files/plan-2pages.pdf` | `make-pdf.ts`: hand-written minimal PDF with vector content on 2 pages (no deps) |
| Bad files | `not-image.png` (text), `truncated.png`, `huge-header.png` (valid IHDR 20000×20000, tiny body) | `make-bad-files.ts` |
| GLB set | `e2e/fixtures/files/glb/{y-up,z-up,mm-scaled,draco,meshopt,multi-mesh,skinned,corrupt,ktx2}.glb`, `external-refs.gltf` | `make-glb.ts` with @gltf-transform (committed output) |
| Real plans | `samples/plans/` (git-ignored; none yet — user decision) | user + `apps/server/scripts/dump-fixture.ts`; how-to in `samples/plans/README.md` |

Committed binary fixtures stay small (< 2 MB total). The encrypted-PDF path is covered by a unit test of the
pdf.js error mapping with **fake error objects** matched by `name` (`PasswordException` → message); Vitest never
imports `pdfjs-dist` (A§1.1).

### 9.8 How agents run everything

**Every agent command runs as `source ~/.nvm/nvm.sh && nvm use 24 >/dev/null && <cmd>`** — one Bash call, one
line. The machine's nvm default (Node 20) is left alone; shell state doesn't persist between agent calls, so the
prefix is never optional. `<cmd>` below is what goes after it. Without it, the Node guard (A§1.4) stops the
server and `pnpm test` with a clear message.

| Command (`<cmd>`) | Does |
|---|---|
| `pnpm install` | installs; nothing compiles (better-sqlite3 13 ships its N-API binary; pnpm lists it as an ignored build — expected, never approve it) |
| `pnpm typecheck` | `tsc -p` in every package (parallel) |
| `pnpm lint` | `biome check .` (lint + format check + import rules) |
| `pnpm format` | `biome check --write .` |
| `pnpm test` | all Vitest projects (unit, property, component, server integration, detection smoke) — target < 60 s |
| `pnpm test -- --project domain` | one project |
| `pnpm bench` | detection accuracy gates (A§9.4) |
| `pnpm e2e:install` | `playwright install chromium` (once; add `webkit firefox` for smoke) |
| `pnpm e2e` | builds web, runs Chromium E2E (all non-@perf/@smoke specs) |
| `pnpm e2e -- specs/m2-trace-apartment.spec.ts` | one spec |
| `pnpm e2e:smoke` / `pnpm e2e:perf` | WebKit+Firefox smoke / headed GPU perf |
| `pnpm verify` | typecheck → lint → test → bench → e2e (the hand-off gate) |

Microbenchmark assertions (geometry ≤ 2 ms, collision ≤ 4 ms) report the **median of ≥ 20 runs** and assert
against a generous bound (10 ms / 4 ms), so they don't flake on a busy machine.

---

## 10. Dev workflow

### 10.1 Scripts

```jsonc
// package.json (root)
{
  "scripts": {
    "dev": "pnpm --parallel --filter @hvm/server --filter @hvm/web run dev",
    "start": "pnpm --filter @hvm/web run build && pnpm --filter @hvm/server run start",
    "typecheck": "pnpm -r --parallel run typecheck",
    "lint": "biome check .",
    "format": "biome check --write .",
    "test": "vitest run",
    "test:watch": "vitest",
    "bench": "pnpm --filter @hvm/detection run bench",
    "e2e:install": "pnpm --filter @hvm/e2e exec playwright install chromium",
    "e2e": "pnpm --filter @hvm/web run build && pnpm --filter @hvm/e2e exec playwright test --project=chromium",
    "e2e:smoke": "pnpm --filter @hvm/web run build && pnpm --filter @hvm/e2e exec playwright test --project=webkit --project=firefox --grep @smoke",
    "e2e:perf": "pnpm --filter @hvm/web run build && pnpm --filter @hvm/e2e exec playwright test --project=chromium-gpu --grep @perf",
    "verify": "pnpm typecheck && pnpm lint && pnpm test && pnpm bench && pnpm e2e",
    "synth:dump": "pnpm --filter @hvm/detection run synth:dump",
    "fixture:dump": "pnpm --filter @hvm/server run fixture:dump"
  }
}
// apps/server: "dev": "tsx watch src/main.ts", "start": "HVM_SERVE_WEB=1 tsx src/main.ts",
//              "start:e2e": "tsx src/main.ts", "typecheck": "tsc -p tsconfig.json",
//              "fixture:dump": "tsx scripts/dump-fixture.ts"
// apps/web:    "dev": "node scripts/copy-vendor.mjs && vite", "build": "node scripts/copy-vendor.mjs && vite build",
//              "typecheck": "tsc -p tsconfig.json"
// packages/detection: "bench": "tsx tools/bench.ts", "synth:dump": "tsx tools/synth-dump.ts"
```

Pre/post script hooks are not relied upon (explicit `&&` chains instead).

### 10.2 Ports and environment

| Variable | Default | Meaning |
|---|---|---|
| `HVM_PORT` | `5174` | Fastify port, always bound to `127.0.0.1` |
| `HVM_DATA_DIR` | `<repo>/data` | data dir (R-03) |
| `HVM_SERVE_WEB` | unset | `1` ⇒ serve `apps/web/dist` (used by `pnpm start` and e2e) |
| `HVM_LOG_LEVEL` | `info` | pino level |
| `HVM_BENCH_TIME_FACTOR` | `1` | multiplies the bench time budget on slower machines |

- `pnpm dev`: Vite on **http://127.0.0.1:5173** (`server.host '127.0.0.1'`, `strictPort: true`) and Fastify on
  `127.0.0.1:5174`. Open 5173.
- `pnpm start`: one process on **http://127.0.0.1:5174** (built web + API).
- E2E: `127.0.0.1:5199`.

### 10.3 Vite config essentials

```ts
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true,
            proxy: { '/api': { target: 'http://127.0.0.1:5174', changeOrigin: false } } },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2000 },
});
```

The server's `Host` guard checks the hostname only (`127.0.0.1`/`localhost`, any port), so proxied requests that
keep `Host: 127.0.0.1:5173` pass.

### 10.4 TypeScript

`tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "lib": ["ES2023"],
    "strict": true, "noUncheckedIndexedAccess": true, "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true, "useUnknownInCatchVariables": true,
    "verbatimModuleSyntax": true, "isolatedModules": true, "resolveJsonModule": true,
    "forceConsistentCasingInFileNames": true, "skipLibCheck": true, "noEmit": true
  }
}
```

Per package: `domain`, `shared`, `detection` (src): `"types": []`; `detection/tools`: separate
`tsconfig.tools.json` with `"types": ["node"]` (Node 24 typings, `@types/node` 24); `server`: `"types": ["node"]`; `web`:
`"lib": ["ES2023", "DOM", "DOM.Iterable", "WebWorker"], "jsx": "react-jsx", "types": ["vite/client"]` (DOM +
WebWorker together verified to typecheck; worker files start with
`declare const self: DedicatedWorkerGlobalScope;`). `exactOptionalPropertyTypes` stays off (friction with r3f
props, little value). Biome `suspicious.noExplicitAny` is set to `error` everywhere.

### 10.5 Conventions

- Named exports only; one concept per file; files `camelCase.ts`, components `PascalCase.tsx`.
- No default `console.log` in committed code except the server logger and CLIs.
- Domain functions document their units in parameter names (`…Cm`, `…Deg`, `…Px`, `…M`).
- Every PR/hand-off: `pnpm typecheck && pnpm lint && pnpm test` green, plus the E2E specs of its milestone.
- **Hand-off note template** (one per WP, in the PR description):
  1. *Contract changes* (A§4–A§6 diffs, with the commit that landed them on `main`);
  2. *Deviations* from this document and why;
  3. *Spike results* (numbers);
  4. *Measurements* (bench table, perf numbers, test counts);
  5. *Wiring requests* for other WPs (should be empty if seams were used);
  6. *Known gaps*.

---

## 11. Implementation work breakdown (parallel agents)

### 11.1 Phases and dependency graph

```
Phase 0  WP-00 scaffold + contracts + ALL seams (registries pre-filled, placeholders, stubs)
Phase 1  WP-01 geometry contract (+openingFit) | WP-02 server (complete API, sniffing impl) | WP-03 web shell + Home
         | WP-04a synth + ground truth + metrics + bench CLI | WP-04b detection stages + pipeline
         | WP-05 catalog builders + GLB math | WP-10a store core
Phase 2  WP-06 structure ops | WP-07 arrange/export/walk domain | WP-08 items/layouts domain
         | WP-10b plan view + workspace chrome | WP-11 3D view (fixture page first; integrates after 10a/10b)
Phase 3  WP-10c import + calibration (M1 complete)
Phase 4  WP-20 structure editor UI (M2)   ∥   WP-30 items & library UI (M5)
Phase 5  WP-21 detection UI (M3) | WP-40 arrange + 2D exports UI (M6) | WP-41 GLB (M7) | WP-42 layouts & compare (M9)
Phase 6  WP-50 3D interaction + walk (M8)
Phase 7  WP-60 hardening (M10)

Critical path: 00 → 03 → 10b → 10c → 30 → 40 → 50 → 60   (each node one agent-sized package)
```

| WP | Starts after | Milestone(s) | Track |
|---|---|---|---|
| WP-00 | — | M0 (scaffold) | — |
| WP-01 | 00 | M0 (§2.1 function) | A |
| WP-02 | 00 | M0 + API for all later milestones | — |
| WP-03 | 00 | M0 | — |
| WP-04a | 00 | M3 core | B |
| WP-04b | 00 (unit-level); tuning needs 04a; additive filter needs 01 | M3 core, R-68 | B |
| WP-05 | 00 | M5/M7 pure parts | D |
| WP-10a | 00 | M1 (R-05f, R-02) | A |
| WP-06 | 01 | M2/M3 logic | A |
| WP-07 | 01, 05 | M6/M8 logic | A |
| WP-08 | 05 | M5/M9 logic | D |
| WP-10b | 03, 10a, 01 | M1 | A |
| WP-11 | 01, 05 (fixture page); 10a + 10b to integrate | M4 | C |
| WP-10c | 10a, 10b, 02 | M1 | A |
| WP-20 | 10c, 06 | M2 | A |
| WP-30 | 10c, 08, 11 | M5 | D |
| WP-21 | 20, 04a, 04b | M3 integration | B |
| WP-40 | 30, 07 | M6 | A |
| WP-41 | 30 | M7 | D |
| WP-42 | 30, 08 | M9 | D' |
| WP-50 | 40, 11 | M8 | C |
| WP-60 | all | M10 | — |

**Integration rule.** A WP may start against a contract from this document before its provider lands, using
the stubs from WP-00, but it is *done* only when integrated against the real provider and its gates pass.

### 11.2 Work packages

Each WP lists **owns** (exclusive write access), **consumes**, **provides** and **definition of done** (DoD).
Every DoD implicitly includes: `pnpm typecheck`, `pnpm lint`, `pnpm test` green under Node 24; no new
dependency outside A§1 without a note; no edits outside the owned list (A§11.3); a hand-off note (A§10.5).

---

#### WP-00 — Scaffold, contracts and seams (serial foundation, 1 agent)

- **Owns:** root files (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`,
  `vitest.config.ts`, `playwright.config.ts`, `.nvmrc` = `24`, `.gitignore`); every `package.json`/`tsconfig*.json`/
  `vitest.config.ts`; `samples/plans/README.md`; `packages/domain/src/{model,units,detection}/**` (complete);
  `packages/shared/src/{schemas,api}/**` (complete) and `shared/src/files/**` (**signatures + stubs only**);
  complete barrels (A§3.4); **stubs for every public function in A§4–A§5** (`throw new Error('not implemented:
  <name> (WP-xx)')`); `packages/domain/src/testing/` skeleton files (A§4.12); `packages/detection/src/types.ts`;
  in `apps/web/src`: `store/store.ts` + `store/selectors.ts` **types and signatures**, every registry and
  placeholder and mount point of A§7.0 — incl. the Items/Library panels, `plan2d/dropItem.ts`, detection dialogs
  and subscription hook, `ImportPlanFlow`/`RecalibrateDialog`, GLB entry and badge, 3D mount points (with the
  `ModelItems` → `ModelBoxesFallback` re-export), `export/download.ts`, `workers/rasterPrepare.ts` (complete
  entries, stub implementations in the owners' files), `editor/tools/types.ts`,
  `workers/raster.protocol.ts`, `detection/protocol.ts`, `testing/hooks.ts` (`registerTestHook`);
  `e2e/support/test.ts` (no-external fixture).
- **Provides:** a compiling workspace with every contract and seam as code; `createDefaultDoc`, `migrateDoc`,
  units, limits, `DomainError` codes, detection data types.
- **DoD:** clean `pnpm install` under Node 24 loads better-sqlite3 (a 3-line smoke test opens `:memory:`) and
  shows better-sqlite3 only as an ignored build; `source ~/.nvm/nvm.sh && nvm exec 20 pnpm test` once prints the
  Node-guard message (A§1.4) instead of a SIGSEGV (WP-00 writes the root `vitest.config.ts` guard and
  `apps/server/src/nodeGuard.ts`, which then passes to WP-02);
  `pnpm typecheck/lint/test` green; zod↔type `Equals` asserts compile; `ProjectDocSchema.parse(createDefaultDoc())`
  round-trip; zod rejects NaN, ±Infinity, out-of-world coordinates and a 0.5 cm wall; `units` tests; Biome
  rejects a planted `import 'node:fs'` in domain and `@hvm/detection` in `apps/server/src` (then removed); the
  R-04 fixture fails a planted worker request (then removed); README "Commands" section (A§9.8).
- **Size:** ~1 day. Must merge before Phase 1 starts.

#### WP-01 — Domain geometry contract (+ opening fit) [M0, critical]

- **Owns:** `packages/domain/src/geom/**`, `packages/domain/src/walls/{constants,topology,geometry,cache,query,
  openingFit}.ts`, `testing/{structure,arbitraries,docInvariants}.ts`, their tests.
- **Provides:** `assertDocInvariants(doc)` (schema parse + finite geometry; shared by every op-sequence test),
  `buildTopology`, `computeWallGeometry`, `wallGeometryCached` (WeakMap), `clearSpan`,
  `clearSpanOf`, `fitOpening`, `refitOpenings`, `pointOnWall`, `doorSwing`, geom primitives (OBB SAT, ray–OBB,
  ear clipping).
- **DoD:** A§9.2 rows *geom*, *topology*, *solids*, *openings* (examples + properties incl. degenerate
  generators, convexity, finiteness); 150-wall fixture median < 2 ms over 20 runs (asserted < 10 ms).

#### WP-02 — Server, complete API

- **Owns:** `apps/server/src/**`, `apps/server/test/**`, `packages/shared/src/files/**` implementation + tests.
- **Consumes:** `@hvm/shared`, `@hvm/domain` (`createDefaultDoc`, `migrateDoc`).
- **Provides:** every endpoint in A§8.7 (incl. `modelAssets` in the bundle, `GET /api/models?ids=`, model
  library items), migrations, file store, GC, Host guard, `serveWebDist`, native-load error message, sniffing
  (PNG/JPEG segment walk/WebP/PDF/GLB/glTF checks).
- **DoD:** `nvm exec 20 pnpm --filter @hvm/server start` exits 1 with the Node-guard message (main.ts imports the
  guard first and the app dynamically); all A§9.5 integration tests; sniffing tests (EXIF-6 JPEG, a JPEG with a 2 MiB ICC segment before SOF,
  20000×20000 PNG header, external-ref glTF); `pnpm dev` server binds 127.0.0.1:5174 and creates `data/`
  (asserted via `server.address()`); corrupt DB refuses to start with the path printed.

#### WP-03 — Web shell + Home [M0]

- **Owns:** `apps/web/{index.html,vite.config.ts,scripts/**}`, `apps/web/src/{main.tsx,router.tsx,api/**,ui/**,
  home/**}`, global CSS (system font stack), `e2e/specs/m0-*.spec.ts`.
- **Provides:** routing (all routes, incl. `?compare=` and `/dev/3d`, rendering the placeholders; every
  navigation out of the workspace, incl. `popstate`, awaits WP-10a's `navigationGuard.confirmLeave()` stub), API client
  (`ApiError`, timeouts), UI primitives (`Dialog` on native `<dialog>`, `Toast`, `Menu`, `Tooltip`,
  `NumberField`, `LengthField`, `ColorField` with 12 presets), Home (grid, new card, rename/delete, empty-state
  drop zone calling `import/startImportFromHome.ts` — stub owned by WP-10c), full-page "Can't reach the local
  server" + Retry (§5.5), `copy-vendor.mjs`.
- **DoD:** Playwright `m0-project-crud` + the no-external fixture; component tests for `LengthField`/`NumberField`
  (R-29); `pnpm dev` opens Home at 127.0.0.1:5173.

#### WP-04a — Synthetic generator, ground truth, metrics, bench CLI [M3 core, track B]

- **Owns:** `packages/detection/src/{synth,bench}/**`, `packages/detection/tools/**`, their tests.
- **Consumes:** `@hvm/domain` (solids for rasterizing walls; until WP-01 lands, plain rectangles behind
  `drawWalls`), `runDetection` stub.
- **Provides:** `generatePlan`, `GATED_SET`/`TIMING_SET`/`NOISY_SET`/`REPORT_SET`, ground-truth schema,
  normative metrics (A§9.4), `pnpm bench`, `pnpm synth:dump`.
- **DoD:** metric unit tests on all hand-made cases (A§9.2); the bench runs end-to-end with a trivial detector
  (e.g. returns the GT perturbed by a test hook) and reports/gates correctly; synthetic dumps eyeballed (3 PNGs
  attached to the hand-off); real-plan path prints SOFT with an empty `samples/plans/`.

#### WP-04b — Detection stages, pipeline, additive filter, tuning, R-68 [M3 core, track B]

- **Owns:** `packages/detection/src/{image,morph,stages}/**`, `pipeline.ts`, `additive.ts`, `index.ts` re-exports
  already present, their tests.
- **Order:** (1) day-1 spike S2 (A§12); (2) stages one by one with unit tests; (3) outcome/suggestions;
  (4) additive filter (needs WP-01); (5) tune against WP-04a's bench until R-18/R-19 gates pass;
  (6) fuzz robustness; (7) **R-68 (Should)**: band pairing for outlined and coarsely hatched walls, started only
  after (5) passes, reported only. It becomes mandatory before M3 integration **only if** a
  `samples/plans/*.json` tagged `outlined`/`hatched-coarse` appears (none exist now — user decision).
- **DoD:** A§9.2 detection rows; `pnpm bench` passes the hard gates of A§9.4; `runDetection` never throws (fuzz:
  random noise, 1×1, all-black, all-white); additive 10 cm join test.

#### WP-05 — Catalog builders + GLB math [M5/M7 pure parts, track D]

- **Owns:** `packages/domain/src/items/**`, `packages/domain/src/glb/**`, `testing/items.ts`, tests.
- **Provides:** `CATALOG`, `buildParts`, footprint helpers, `newPlacementFromSpec`, `lockedResize`,
  `ORIENTATIONS`, `rotateOrientation`, `snapToOrientation`, `normalizationTransform`, `prefillDims`; fixtures
  `furnished(n)`, `n01()`.
- **DoD:** R-30 property test; GLB closure (|dot| snapping) + normalization properties incl. zero-extent axes.

#### WP-10a — Store core [M1 infrastructure, track A]

- **Owns:** `apps/web/src/store/**` (implementation; `navigationGuard.ts`), `editor/keyboard/**` (incl. `ShortcutOverlay.tsx`; **except** the frozen `shortcuts.ts`),
  `editor/actions/common.ts`, `editor/availability.ts`, `testing/storeHooks.ts`.
- **Consumes:** domain types, `ProjectDocSchema`. **Provides:** the store API of A§7.1–7.5 (history, gestures,
  autosave with the error taxonomy, view-state persistence incl. camera3D scaling on recalibration, selectors,
  `loadProject` with `modelAssets`), keyboard capture stack, availability.
- **DoD:** A§9.2 rows *web/store* and *web/autosave* (incl. preview == commit for every gesture kind, using
  stub ops), `testing/storeHooks.ts` incl. `mutateDoc`, spike S4 (A§12) with numbers.

#### WP-06 — Structure ops [M2/M3 logic, track A]

- **Owns:** `packages/domain/src/walls/edit.ts`, `ops/{walls,openings,detection,settings}.ts`,
  `arrange/snapDraw.ts`, `testing/opArbitraries.ts`, tests.
- **Provides:** A§4.5 ops with degenerate-wall rules, `acceptDetection`, `snapDrawPoint`, `updateSettings`.
- **DoD:** A§9.2 rows *walls edit* and *domain/ops — structure* — including the **random op-sequence property
  test** (A2) over its own ops only: every sequence yields a doc that passes `assertDocInvariants`.

#### WP-07 — Arrangement, export and walk domain [M6/M8 logic, track A]

- **Owns:** `packages/domain/src/arrange/{tolerance,snapItem,collisions,clearances,warnings,snapMeasure}.ts`,
  `packages/domain/src/export/**`, `packages/domain/src/walk/**`, tests.
- **Provides:** `snapToleranceCm`, `snapItem`, collision world + `checkPlacements` + full pass,
  `measureClearances`, `snapMeasurePoint`, CSV/filenames/bounds/legend numbering, `walkStep`.
- **DoD:** A§9.2 rows *arrange*, *export*; collision budget: 1 subject at 200 items, median < 1 ms over 20 runs
  (asserted < 4 ms); `walkStep` slides along walls, passes doors, is blocked by windows.

#### WP-08 — Items and layouts domain [M5/M9 logic, track D]

- **Owns:** `packages/domain/src/ops/{items,layouts}.ts`, `packages/domain/src/layouts/**`,
  `testing/{layouts,itemOpArbitraries}.ts`, tests.
- **DoD:** duplicate gives new lineage; group rotation about bbox centre; `diffLayouts` incl. the deleted-middle
  layout case; `LAST_LAYOUT` error; A§9.2 row *domain/ops — items & layouts* (arbitraries in
  `testing/itemOpArbitraries.ts`).

#### WP-10b — Plan view + workspace chrome [M1, track A, critical]

- **Owns:** `apps/web/src/plan2d/{PlanView.tsx,viewport.ts,renderer.ts,hit.ts,raster/**}`,
  `plan2d/layers/{raster,grid,selection,handles,overlays}.ts`, `editor/tools/{select,pan}.ts`,
  `editor/gestures/marquee.ts` (generic, filter callback), `workspace/**` **except** `RecalibrateDialog.tsx`
  (WP-10c), `slots/warningCount.tsx` (WP-40), `LayoutSwitcher.tsx` (WP-42) and the frozen `statusSlots.ts`
  registry (WP-00) (WorkspaceScreen, Header incl.
  undo/redo buttons, StepTabs, ViewModeSwitch, SaveIndicator + "project no longer exists" banner, StatusBar,
  cursor/scale/zoom slot components, SplitPane, Banners), `panels/toolbar/**`, `panels/inspector/Inspector.tsx`
  (shell), `workers/raster.worker.ts` + `workers/rasterLoad.ts`, `testing/planHooks.ts`.
- **Provides:** `PlanView`/`PlanRenderer`/`Viewport`, pan/zoom (R-28), hit framework, mount points for every
  placeholder (A§7.0), step tabs with Furnish gating, toolbar with availability tooltips (R-14).
- **DoD:** A§9.2 row *web/plan2d*; spike S1 decides tiles (A§12); 8000 px fixture fit-to-view < 2 s (asserted
  < 3 s headless) via a temporary fixture-loading hook until WP-10c lands.

#### WP-11 — 3D view + 3D PNG [M4, track C]

- **Owns:** `apps/web/src/view3d/**` **except** `models/**`, `ModelItems.tsx`, `MissingModelBoxes.tsx` (WP-41),
  `interaction/{picking,floorDrag}.ts`, `controls/WalkRig.tsx` (WP-50) and `interaction/dropItem.ts` (WP-30);
  `view3d/export3d.ts`, `view3d/ModelBoxesFallback.tsx`, `export/{ExportMenu.tsx,download.ts}`,
  `editor/actions/view.ts` (camera presets),
  `testing/view3dHooks.ts`, `e2e/specs/m4-*.spec.ts`.
- **Consumes:** WP-01, WP-05, store selector signatures (WP-00) → implementations (WP-10a), mount point (WP-10b).
- **Provides:** `View3D` (walls with holes, floor with `floorShowsPlan`, instanced procedural items, model
  placements as plain boxes until WP-41, orbit + presets, cutaway, shadows, WebGL-loss overlay, 3D PNG + R-66),
  `/dev/3d` fixture page, `loseContext` hook, mounting `dropItem` in the canvas.
- **DoD:** node tests for `buildWallsGeometry` (incl. join-cap quads) and instance matrices; Playwright
  `m4-split-sync`, `m4-3d-screenshot`; spike S3; N-01 fixture orbiting smoothly (manual note).

#### WP-10c — Import + calibration [M1 complete, track A, critical]

- **Owns:** `apps/web/src/import/{planImport.ts,pdf.ts,ImportPlanFlow.tsx,startImportFromHome.ts}`,
  `workers/rasterPrepare.ts`, `editor/tools/{calibrate,measure}.ts` (`measure.ts` transfers to WP-40 in Phase 5),
  `workspace/RecalibrateDialog.tsx`, `editor/actions/import.ts`, `packages/domain/src/calibration/**`,
  `ops/calibration.ts`, `testing/calibrationOpArbitraries.ts`, `e2e/specs/m1-*.spec.ts`, `e2e/fixtures/make-{plans,pdf,bad-files}.ts` + outputs.
- **Provides:** R-06–R-08, R-11–R-14 (tools), R-13 rescale (pure, with world-extent refusal and tiny-wall
  deletion) + confirm dialog with percentage, basic measure.
- **DoD:** A§9.2 rows *domain/calibration* (incl. the rescale examples, extreme-k property and the mixed all-ops
  sequence moved here from WP-06), *web/tools* (calibrate, measure); Playwright `m1-import-calibrate`,
  `m1-import-pdf`, `m1-import-errors`, `m1-autosave`, `m1-unhappy-load`.

#### WP-20 — Structure editor UI [M2, track A]

- **Owns:** `editor/tools/{wall,door,window,selectStructure}.ts`, `editor/gestures/{wallDrag,openingDrag}.ts`,
  `editor/actions/structure.ts`, `plan2d/layers/{walls,openings,suggestedOpenings}.ts`,
  `panels/inspector/{WallInspector,OpeningInspector,ProjectSettings}.tsx` (incl. R-21 confirm-by-type /
  dismiss, the floor toggle, apply-height-to-all), `e2e/specs/m2-*.spec.ts`.
- **Consumes:** WP-06 ops, WP-10a/b/c. **Provides:** R-21 (UI), R-22–R-27, R-29 for structure, R-25 undoable
  toasts.
- **DoD:** Playwright `m2-trace-apartment`, `m2-plan-screenshot`; a test with `fixtureDoc.withSuggestedOpenings()`
  confirming and dismissing openings.

#### WP-30 — Items & library UI [M5, track D]

- **Owns:** `editor/tools/selectItems.ts`, `editor/gestures/{itemDrag,itemRotate}.ts` (plain move/rotate;
  `itemDrag.ts` transfers to WP-40 in Phase 5, `itemRotate.ts` stays with WP-30), `editor/actions/items.ts`, `plan2d/{glyphs.ts,
  dropItem.ts,layers/items.ts}`, `view3d/interaction/dropItem.ts`, `panels/inspector/PlacementInspector.tsx`,
  `panels/items/**`, `panels/library/**`, `e2e/specs/m5-*.spec.ts`.
- **Consumes:** WP-08 ops, WP-05 builders, WP-11 (3D mount). Calls WP-41's `openGlbImport()` stub from the library
  panel and renders its `BoundsBadge` in `PlacementInspector` (both no-ops until WP-41). **Provides:** R-30–R-34 (incl. save-to-library for
  model placements), R-39–R-41, R-45 keys/handle, item keyboard actions (R, Shift+R, Mod+D, merged arrows,
  Delete, L).
- **DoD:** Playwright `m5-furnish`.

#### WP-21 — Detection UI & integration [M3, track B]

- **Owns:** `apps/web/src/detection/**` (incl. `toAcceptInput.ts`, `useDetectionSubscriptions.ts`),
  `workers/detection.worker.ts`, `editor/actions/detection.ts`, `editor/tools/{detectRegion,eyedropper}.ts`, `plan2d/layers/{proposal,mask}.ts`, `apps/server/scripts/dump-fixture.ts`,
  `e2e/specs/m3-*.spec.ts`.
- **Consumes:** WP-04b, WP-06 (`acceptDetection`), WP-20 (opening inspector), WP-02 (`detection-runs`).
- **DoD:** A§9.2 row *web/detection host*; Playwright `m3-detect`, `m3-detect-failed`; stale-proposal rule
  tested; the dump script produces a valid `GroundTruthFile` + raster PNG from a hand-traced project (tested on a
  temp data dir); `pnpm bench` hard gates still pass.

#### WP-40 — Arrangement + 2D exports UI [M6, track A]

- **Owns:** `plan2d/layers/{snapHighlight,dragLabels,exportDecor}.ts`, `panels/warnings/**`,
  `export/{png2d,csv}.ts` (uses WP-11's `download.ts`), `workspace/slots/warningCount.tsx`, and — **transferred** at Phase 5 start —
  `editor/gestures/itemDrag.ts` (from WP-30) and `editor/tools/measure.ts` (from WP-10c), `e2e/specs/m6-*.spec.ts`.
- **Consumes:** WP-07. **Provides:** R-42–R-48, R-50–R-52 in the UI, R-63, R-65, R-66 (2D/CSV).
- **DoD:** Playwright `m6-arrange-export`; drag-warning symmetry test (A§7.3).

#### WP-41 — GLB pipeline [M7, track D]

- **Owns:** `import/glb/**` (incl. `openGlbImport.ts`), `view3d/models/**` (incl. `BoundsBadge.tsx`),
  `view3d/ModelItems.tsx`, `view3d/MissingModelBoxes.tsx`,
  `e2e/fixtures/make-glb.ts` + outputs, `e2e/specs/m7-*.spec.ts`.
- **DoD:** normalize tests (node, synthetic Z-up/skinned/flat groups); bbox-mismatch warning test;
  Playwright `m7-glb`.

#### WP-42 — Layouts & compare UI [M9, track D']

- **Owns:** `workspace/LayoutSwitcher.tsx`, `compare/**`, `plan2d/layers/diff.ts`, `editor/actions/layouts.ts`,
  `e2e/specs/m9-*.spec.ts`.
- **DoD:** undo of layout delete restores placements and switches layout (R-05b); Playwright `m9-compare`
  (warning counts use WP-07's full pass).

#### WP-50 — 3D interaction + walk [M8, track C]

- **Owns:** `view3d/interaction/{picking,floorDrag}.ts`, `view3d/controls/WalkRig.tsx`,
  `editor/actions/walk.ts`, `testing/perfHooks.ts`, `e2e/specs/{m8-*,perf-drag}.spec.ts`.
- **DoD:** Playwright `m8-3d-drag`; `perf-drag @perf` run once on the user's machine, numbers in the hand-off.

#### WP-60 — Hardening [M10]

- **Owns:** perf fixes (coordinated per file with the coordinator), `e2e/specs/{m10-journey,smoke}.spec.ts`.
- **DoD:** N-01–N-04 measured and recorded; `pnpm verify` green; `m10-journey` green; smoke on WebKit and Firefox;
  Could items only if time remains.

### 11.3 Collision-avoidance and contract-change rules

1. Write only inside your **owns** list. Registries, barrels and mount points are frozen after WP-00: you fill
   the implementation file your entry already imports.
2. **Ownership transfers** (`itemDrag.ts` WP-30 → WP-40, `measure.ts` WP-10c → WP-40) are sequential handovers at
   a phase boundary, never co-ownership.
3. Need a change in someone else's file? Request it in your hand-off note ("Wiring requests"); if the owner WP is
   already done, the coordinator assigns the minimal edit.
4. **Contract-change rule.** After WP-00, any change to A§4–A§6 (types, signatures, schemas, protocols) lands as
   its own small commit on `main`, approved by the coordinator, and every active branch rebases onto it before
   continuing. Never change a contract inside a feature branch.
5. Each WP adds its E2E specs as new files; shared Playwright helpers go in new files under `e2e/support/`.
6. Merge order follows the graph; rebase before hand-off and re-run `pnpm test`.

---

## 12. Risks and technical spikes

Spikes are time-boxed (≤ ½ day each) and happen at the start of the WP that owns them; results go into the
hand-off note and, if they change a decision, into this document (contract-change rule, A§11.3).

| # | Spike | Question | Exit criterion / fallback |
|---|---|---|---|
| S1 (WP-10b) | Large raster in Canvas2D | 8000×6000 PNG: worker decode → **one** transferred `ImageBitmap` + overview; pan/zoom at 60 fps in Chrome **and Safari** (Safari's canvas/bitmap memory limits); memory < 600 MB | Pass → single bitmap (default). Fail in Safari → switch `RasterHandle.full` to 2048² tiles (`tiled: true`); still no pyramid. |
| S2 (WP-04b) | Detection speed in JS | EDT, open/close, top-hat, Zhang–Suen on a 4000×3000 mask; target ≤ 2.5 s total for morphology+skeleton on M1 | Pass → proceed. Fail → foreground-list Zhang–Suen, Uint32 bit-packing for morphology, or skeleton via EDT ridge; no WASM in v1. |
| S3 (WP-11) | Headless WebGL in Playwright | Chromium headless renders r3f + shadows; screenshot stable across runs | Fail → run 3D e2e with `--use-angle=swiftshader` explicitly; screenshot test tolerant (0.02) or replaced by pixel probes. |
| S4 (WP-10a) | Immer at drag rate | (a) `produce` on the N-01 doc + 1000 placements per pointer move, target < 1 ms; (b) a wall-endpoint drag on N-01 (150 walls): preview + `computeWallGeometry` + 3D wall rebuild per move, target < 8 ms | Fail (a) → gesture keeps `overrides: Record<Id, Pose>` applied in selectors instead of a full preview doc (same renderer API). Fail (b) → incremental geometry for the dragged node's neighbourhood + 3D rebuild throttled to every other frame. |

| Risk | Impact | Mitigation |
|---|---|---|
| Node 24 required (user decision); this machine's nvm default is Node 20, where better-sqlite3 segfaults | Opaque crashes; agents improvise (e.g. change pins) | `.nvmrc` = 24, `engines.node >=24`; Node guard before better-sqlite3 loads in server, dump script and root Vitest config (A§1.4); every agent command prefixed with `nvm use 24` (A§9.8); nvm default deliberately untouched. All pins verified together on Node 24.18 (A§1). |
| better-sqlite3 native module | `pnpm install` / server start fails | 13.x is N-API with prebuilt binaries inside the package (no compile, same binary on any Node ≥ 22); WP-00 DoD checks a clean install; `main.ts` prints a clear message (A§1.4) if loading fails. |
| pdf.js in Node | Vitest crashes ("DOMMatrix is not defined" with the main build on Node 24) | Node tests never import `pdfjs-dist`; PDF error mapping is tested with fake error objects; PDF import is covered by Playwright (A§1.1, A§9.7). |
| Detection misses on real plans; **no real samples yet** (user decision) | Core promise unproven on real plans | R-67 stays **soft** (reported); synthetic gates hard and normative (A§9.4); colour eyedropper; ROI; manual drawing fallback; spike S2 early; generator built *from* domain solids. `samples/plans/` + dump script ready, and the real gate becomes hard with a one-line flag once plans arrive. |
| Outlined / coarse-hatched walls (R-68 Should) | Such plans detect poorly | Band pairing is WP-04b step 7 (after R-18 passes); promoted to Must only if real samples of that style appear. |
| Wall-join edge cases (acute, unequal thickness, ≥ 3-wall nodes, short walls) | Visual gaps, wrong snapping, NaN | One function (A§4.4) with property tests incl. degenerate generators, convexity and finiteness; zod `.finite()` + world extent; post-op validation in dev (A§7.2). |
| Whole-document autosave on big projects | Slow saves | Measured size ≈ 1 MB at 10 layouts; if > 5 MB ever, switch to patch upload (`PATCH /doc` with immer patches) — the history already has them. |
| Two tabs on one project | Silent overwrite | Last write wins (§7); `overwroteNewer` is already returned for the M10 Could; a deleted project surfaces as 404 (A§7.4). |
| pdf.js on the main thread | 1–3 s jank during PDF import | Import is modal with a spinner; outside the R-15 budget. If too slow: render via pdf.js in a worker with `OffscreenCanvas` — contained in `import/pdf.ts`. |
| CDN fetches by libraries (R-04) | Breaks local-only | Biome bans the known drei components; vendor files copied locally; context-level E2E fixture fails on any non-localhost request, proven against a worker request in WP-00. |
| Agent collisions in shared web files | Merge pain | Seams created complete by WP-00, exclusive ownership, sequential transfers, contract-change rule (A§7.0, A§11.3). |
| WebGL context loss / no GPU | 3D unavailable | Overlay + Retry (E2E-tested via `loseContext`); 2D unaffected (§7). |
