import { computeWallGeometry } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { hitTest } from '../../src/plan2d/hit';
import { selectPlanInput } from '../../src/plan2d/planInput';
import { createAppStore } from '../../src/store/store';

function measure(runs: number, fn: (i: number) => void): { median: number; p95: number } {
  for (let i = 0; i < 20; i++) fn(i);
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn(i);
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { median: times[Math.floor(runs / 2)] ?? 0, p95: times[Math.floor(runs * 0.95)] ?? 0 };
}
const fmt = (m: { median: number; p95: number }) => `median ${m.median.toFixed(3)} ms, p95 ${m.p95.toFixed(3)} ms`;

/** Spike S4(b) (A§12) on the real N-01 fixture, with the real WP-01 geometry, plus the plan view's own hit cost. */
describe('S4(b) on N-01: 150 walls, 200 placements', () => {
  const doc = fixtureDoc.n01();
  const wallId = Object.keys(doc.walls)[40] as string;

  it('wall-endpoint drag preview + computeWallGeometry per pointer move stays within the 8 ms budget', () => {
    const wall = doc.walls[wallId];
    if (!wall) throw new Error('fixture');
    const m = measure(300, (i) => {
      const preview = produce(doc, (d) => {
        const w = d.walls[wallId];
        if (w) w.b = { x: wall.b.x + (i % 40) - 20, y: wall.b.y + (i % 30) - 15 };
      });
      computeWallGeometry(preview.walls, preview.openings);
    });
    console.log(`S4b N-01: wall-endpoint preview (immer) + computeWallGeometry: ${fmt(m)}`);
    expect(m.median).toBeLessThan(8);
  });

  it('the plan view input and a hit test per pointer move are negligible next to that', () => {
    const store = createAppStore({
      projectId: 'p',
      doc,
      view: {
        step: 'setup',
        viewMode: '2d',
        activeLayoutId: 'layout-1',
        camera2D: null,
        camera3D: null,
        planHidden: false,
      },
      plan: null,
      modelAssets: [],
    });
    const m = measure(500, (i) => {
      store.getState().setHover(null);
      const input = selectPlanInput(store.getState());
      hitTest({ x: (i * 7) % 900, y: (i * 13) % 900 }, 6, input);
    });
    console.log(`S4b N-01: selectPlanInput (cached geometry) + hitTest: ${fmt(m)}`);
    expect(m.median).toBeLessThan(2);
  });
});
