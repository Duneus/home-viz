import { computeWallGeometry, type ProjectDoc } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { buildWallsGeometry } from '../src/view3d/geometry/wallsGeometry';

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? Number.NaN;

/**
 * Spike S4 (b), 3D share (A§12): a wall-endpoint drag on N-01 (150 walls) costs preview (immer) + `computeWallGeometry`
 * + the 3D wall rebuild per pointer move, target < 8 ms. WP-10a measured the preview, WP-10b the geometry; this adds
 * `buildWallsGeometry` and prints the three numbers.
 */
describe('S4(b): wall-endpoint drag on N-01', () => {
  it('preview + geometry + 3D wall rebuild stays within 8 ms (median)', () => {
    const doc = fixtureDoc.n01();
    const id = Object.keys(doc.walls)[75] as string;
    const preview: number[] = [];
    const geometry: number[] = [];
    const rebuild: number[] = [];
    const total: number[] = [];
    for (let i = 0; i < 80; i++) {
      const t0 = performance.now();
      const next: ProjectDoc = produce(doc, (d) => {
        const w = d.walls[id];
        if (w) w.b.x += 40 + (i % 20) * 3;
      });
      const t1 = performance.now();
      const geo = computeWallGeometry(next.walls, next.openings);
      const t2 = performance.now();
      const g = buildWallsGeometry(geo, next.walls, { cutawayHeightCm: null });
      const t3 = performance.now();
      g.dispose();
      if (i >= 10) {
        preview.push(t1 - t0);
        geometry.push(t2 - t1);
        rebuild.push(t3 - t2);
        total.push(t3 - t0);
      }
    }
    console.info(
      `S4(b) N-01 median ms: preview ${median(preview).toFixed(2)}, computeWallGeometry ${median(geometry).toFixed(2)}, ` +
        `3D wall rebuild ${median(rebuild).toFixed(2)}, total ${median(total).toFixed(2)}`,
    );
    expect(median(total)).toBeLessThan(8);
  });
});
