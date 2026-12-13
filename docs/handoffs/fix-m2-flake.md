# Fix: intermittent m2-trace-apartment failure (openingCount 2, expected 3)

## Symptom
`e2e/specs/m2-trace-apartment.spec.ts` failed under CPU load at line 75 (the Shift+click passage on the bottom wall;
line 87 was never the cause, it only ever failed at 75). Reproduced at 3 of 60 attempts with `--repeat-each=60
--workers=10` and 30 `yes` processes running.

## Root cause (app bug, `PlanController`)
The plan view cached its size (`width`/`height`) from a `ResizeObserver` callback, but every pointer event and
`clientOf()` (the `worldToClient` test hook) combined that cached size with a fresh `getBoundingClientRect()`.
The first wall removes the "Detect walls or draw them" banner (41 px) above the plan, so the plan view grows by 41 px.
The camera is not refitted, so the content moves by half of that. Between the layout change and the observer callback
(the main thread is saturated under load; the trace shows a 1.8 s click) the lookup and the pointer event can see
different sizes. In the failing trace the third room corner, clicked for world y = 550, landed at y = 499, so the
bottom wall was 51 cm short of `ROOM.y1`; the passage click at y = 550 then hit no wall and nothing was placed.
Nothing earlier failed because the later steps (partition end, selection) tolerate the shifted wall.

## Fix
`PlanController.viewport()` now calls `syncSize()`, which re-reads the root element size and applies it (canvas backing
size included) when it differs from the cached one, so lookups and pointer events always use the layout as it is now.
`clientOf()` computes the viewport before reading the canvas rect. The ResizeObserver stays as the notification path.
Unit test: `apps/web/test/plan2d/controllerSize.dom.test.ts` (fails without the fix).

## Verification
- 60 attempts, 10 workers, 30 busy loops: 0 failures at line 75 (3 before the fix).
- 30 attempts, 4 workers, 12 busy loops: 30 passed, no retries needed.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (1396 tests), `pnpm e2e` twice: green, no flaky tests.

## Not changed
Under the extreme load above, two other waits still occasionally time out after 5 s (`camera2D` not set at line 36,
and the wall count after `page.reload()` at line 153). They are slow page loads, not logic errors, and did not occur
at the moderate load.
