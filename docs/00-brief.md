# Home Viz Maker — Requirements Brief (user decisions)

Local-only web app for planning furniture placement in an apartment. Not deployed anywhere;
runs on the user's machine (macOS, Node 20.19, pnpm 10 available; no bun, no uv).

## Core goals (from the user)
- UI must be clear and usable.
- Input: an image of a top-view floor plan.
- Move items around, import items based on their size, render them.
- Render an apartment preview in 3D with a performant 3D library.
- Local storage: files stored plainly on disk, data in an SQLite DB.

## Decisions made by the user
1. **Scale**: calibrate by line — click two points on the plan along a known dimension, enter its real
   length (cm). Re-calibratable later.
2. **Walls**: AUTO-DETECT walls from the image + manual fix (user can add/move/delete walls; place
   doors/windows). Walls are needed for the 3D view.
3. **Items** (all three):
   - Built-in catalog of parametric types (bed, sofa, wardrobe, table, chair, desk, shelf, fridge, …)
     rendered as simple procedural 3D shapes; user sets W×D×H, name, color.
   - Custom box items (named colored box with W×D×H).
   - Upload 3D models (.glb/.gltf), auto-scaled to entered dimensions.
   - (NOT selected: scraping product URLs.)
4. **Organization**: multiple projects (apartments); each has walls + several named furniture layouts
   (variants) that can be duplicated and compared. Reusable item library across projects.
5. **Stack**: TypeScript everywhere. React + Three.js (react-three-fiber) frontend; Node (Fastify +
   better-sqlite3) backend; wall detection as a TS image-processing pipeline in a Web Worker.
6. **Formats**: PNG/JPG/WebP + PDF (first page rasterized client-side via pdf.js).
7. **Features selected**:
   - Collision & wall warnings; snap items flush to walls; rotation in 90° steps (free rotation with modifier).
   - Measure tool; show item dimensions and distance-to-nearest-wall while dragging.
   - Export 2D plan / 3D view as PNG; export item list as CSV.
   - (NOT selected: JSON project export/import. Undo/redo was not explicitly selected — basic undo is
     still reasonable usability hygiene; planner may scope it as a should-have.)
8. **3D view**: split 2D/3D side by side (or toggle), live-synced; items draggable on the floor in 3D
   too; orbit camera + optional first-person walk mode.

## Defaults (assumed, not asked)
- Metric units (cm), English UI, desktop Chrome/Safari/Firefox latest. Single floor per project.

## Process requirements
- Plan → validated by a higher model → iterate until solid.
- Architecture + tech stack (modular, testable, easy to build, tests included) → validated by a
  higher model → iterate.
- Implementation with Sonnet; all happy paths working; some unhappy paths covered.
