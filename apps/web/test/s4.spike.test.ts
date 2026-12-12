import { computeWallGeometry, type Opening, type Placement, type ProjectDoc, type Wall } from '@hvm/domain';
import { ProjectDocSchema } from '@hvm/shared';
import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { baseDoc, makeStore, placement, setPose, wall } from './support/stubOps';

/**
 * Spike S4 (A§12): immer at drag rate. N-01 scenario: 150 walls, 1000 placements (A§12 says "N-01 doc + 1000
 * placements", five layouts of 200), 60 openings. Numbers are printed (run with `--reporter=verbose`) and copied into
 * docs/handoffs/WP-10a.md; the assertions are the A§12 targets on the median (p95 is printed; it jitters when other processes run).
 */
function n01Doc(): ProjectDoc {
  const doc = baseDoc();
  doc.walls = {};
  doc.openings = {};
  doc.placements = {};
  for (let i = 0; i < 150; i++) {
    const row = Math.floor(i / 15);
    const col = i % 15;
    const w: Wall = wall(`w${i}`, col * 400, row * 300, col * 400 + 380, row * 300 + (i % 2) * 20);
    doc.walls[w.id] = w;
  }
  for (let i = 0; i < 60; i++) {
    const o: Opening = {
      id: `o${i}`,
      wallId: `w${i}`,
      type: i % 2 ? 'window' : 'door',
      status: 'confirmed',
      offsetCm: 190,
      widthCm: 90,
      heightCm: 205,
      sillCm: 0,
      hinge: 'start',
      swing: 'left',
      guessedType: null,
    };
    doc.openings[o.id] = o;
  }
  const layouts = ['layout-1', 'layout-2', 'layout-3', 'layout-4', 'layout-5'];
  for (const [i, id] of layouts.entries()) {
    doc.layouts[id] = { id, name: `Layout ${i + 1}`, sortOrder: i, createdAt: 'x' };
  }
  for (let i = 0; i < 1000; i++) {
    const p: Placement = placement(`p${i}`, layouts[i % 5] ?? 'layout-1', (i % 40) * 120, Math.floor(i / 40) * 100, i);
    doc.placements[p.id] = p;
  }
  return doc;
}

function measure(n: number, fn: (i: number) => void): { median: number; p95: number; max: number } {
  for (let i = 0; i < 50; i++) fn(i); // warm-up
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    fn(i);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))] as number;
  return { median: at(0.5), p95: at(0.95), max: times[times.length - 1] as number };
}

const fmt = (m: { median: number; p95: number; max: number }) =>
  `median ${m.median.toFixed(3)} ms, p95 ${m.p95.toFixed(3)} ms, max ${m.max.toFixed(3)} ms`;

describe('S4: immer at drag rate on the N-01 document', () => {
  const doc = n01Doc();

  it('the fixture is a valid document', () => {
    expect(ProjectDocSchema.safeParse(doc).success).toBe(true);
    expect(Object.keys(doc.walls)).toHaveLength(150);
    expect(Object.keys(doc.placements)).toHaveLength(1000);
  });

  it('(a) produce per pointer move < 1 ms: one item, and a 20-item multi-drag', () => {
    const one = measure(2000, (i) => {
      produce(doc, (d) => {
        const p = d.placements.p10;
        if (p) {
          p.xCm = 100 + i;
          p.yCm = 100 + i;
        }
      });
    });
    const twenty = measure(2000, (i) => {
      produce(doc, (d) => {
        for (let k = 0; k < 20; k++) {
          const p = d.placements[`p${k * 7}`];
          if (p) {
            p.xCm = 100 + i + k;
            p.yCm = 100 + i;
          }
        }
      });
    });
    console.log(`S4a produce, 1 item:   ${fmt(one)}`);
    console.log(`S4a produce, 20 items: ${fmt(twenty)}`);
    expect(one.median).toBeLessThan(1);
    expect(twenty.median).toBeLessThan(1);
  });

  it('(a) the whole store path (updateGesture: produce + setState + subscribers) < 1 ms', () => {
    const store = makeStore(doc, { activeLayoutId: 'layout-1' });
    let notified = 0;
    store.subscribe(
      (s) => s.gesture?.preview,
      () => {
        notified += 1;
      },
    );
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move', subjectIds: ['p10'] });
    const m = measure(2000, (i) => store.getState().updateGesture(setPose('p10', 100 + i, 100 + i)));
    console.log(`S4a updateGesture (store + 1 subscriber): ${fmt(m)}`);
    expect(notified).toBeGreaterThan(2000);
    expect(m.median).toBeLessThan(1);
  });

  it('commit cost (not per-frame): execute with patches, history push and post-op validation', () => {
    const store = makeStore(doc, { activeLayoutId: 'layout-1' });
    const env = import.meta.env as Record<string, unknown>;
    env.DEV = false; // a production build: no post-op validation
    const plain = measure(200, (i) => {
      store.getState().execute('Move', setPose('p10', i, i));
    });
    env.DEV = true;
    const checkedStore = makeStore(doc, { activeLayoutId: 'layout-1' });
    const checked = measure(50, (i) => {
      checkedStore.getState().execute('Move', setPose('p10', i, i), { validate: true });
    });
    console.log(`S4 commit via execute, no validation:   ${fmt(plain)}`);
    console.log(`S4 commit via execute, with zod check:  ${fmt(checked)} (dev/test/E2E builds only)`);
    expect(plain.median).toBeLessThan(5);
  });

  it('(b) wall-endpoint drag on 150 walls: store preview, then computeWallGeometry if implemented', () => {
    const store = makeStore(doc, { activeLayoutId: 'layout-1' });
    store.getState().beginGesture({ kind: 'wall-endpoint', label: 'Move wall end', subjectIds: ['w7'] });
    const preview = measure(2000, (i) => {
      store.getState().updateGesture((d) => {
        const w = d.walls.w7;
        if (w) w.b = { x: 380 + (i % 50), y: 40 + (i % 30) };
      });
    });
    console.log(`S4b store preview of a wall endpoint: ${fmt(preview)}`);
    expect(preview.median).toBeLessThan(1);

    let geometry: ReturnType<typeof measure> | null = null;
    try {
      const g = store.getState().gesture?.preview as ProjectDoc;
      computeWallGeometry(g.walls, g.openings);
      geometry = measure(200, (i) => {
        const d = produce(doc, (x) => {
          const w = x.walls.w7;
          if (w) w.b = { x: 380 + (i % 50), y: 40 };
        });
        computeWallGeometry(d.walls, d.openings);
      });
    } catch (e) {
      if (!/not implemented/.test(String(e))) throw e;
    }
    console.log(
      geometry
        ? `S4b preview + computeWallGeometry: ${fmt(geometry)}`
        : 'S4b computeWallGeometry is a WP-01 stub: geometry + 3D rebuild share of the 8 ms budget not measurable yet',
    );
    if (geometry) expect(geometry.median).toBeLessThan(8);
  });
});
