# Real floor plans (optional)

Real plans are git-ignored (everything in this folder except this README). None are shipped; detection
accuracy is gated on synthetic plans, and real plans are reported as a soft gate (R-67).

To add one:

1. Run `pnpm dev`, create a project and import the plan.
2. Calibrate the scale and trace the walls by hand (doors and windows are optional).
3. Dump it as a ground-truth fixture:

   ```
   pnpm fixture:dump -- --project <project-id> --name <name> --tags clean,filled
   ```

   This writes `samples/plans/<name>.json` (ground truth) and `samples/plans/<name>.raster.png`.
4. Re-run `pnpm bench`; the plan appears in the "real" set with PASS/MISS marks per target.

Allowed tags: `clean`, `noisy`, `filled`, `hatched-fine`, `hatched-coarse`, `outlined`, `light-fill`,
`shaded-touching`. If a plan tagged `outlined` or `hatched-coarse` is added, tell the coordinator: R-68 would be
promoted to Must.
