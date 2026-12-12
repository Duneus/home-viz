import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type DetectedWall, type DetectionResult, runDetection, type StageName } from '../src';
import type { RgbaImage } from '../src/types';
import { inputFor, mulberry32, sanityApartment } from './helpers';

type P = { x: number; y: number };

/** Distance from p to segment ab and the undirected angle between ab and cd, for the bench-style match rule. */
const distToSeg = (p: P, a: P, b: P): number => {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby || 1)));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
};
const angleBetween = (a1: P, a2: P, b1: P, b2: P): number => {
  const d = Math.atan2(a2.y - a1.y, a2.x - a1.x) - Math.atan2(b2.y - b1.y, b2.x - b1.x);
  const deg = Math.abs((d * 180) / Math.PI) % 180;
  return Math.min(deg, 180 - deg);
};

function samples(a: P, b: P): P[] {
  const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 2));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
}

function matchShare(
  from: Array<{ a: P; b: P; thicknessCm: number }>,
  to: Array<{ a: P; b: P; thicknessCm: number }>,
  useFromThickness: boolean,
): number {
  let hit = 0;
  let total = 0;
  for (const f of from) {
    for (const s of samples(f.a, f.b)) {
      total++;
      const ok = to.some((t) => {
        const tol = Math.max(5, (useFromThickness ? f.thicknessCm : t.thicknessCm) / 2);
        return distToSeg(s, t.a, t.b) <= tol && angleBetween(f.a, f.b, t.a, t.b) <= 10;
      });
      if (ok) hit++;
    }
  }
  return hit / total;
}

const shifted = (walls: DetectedWall[], dx: number, dy: number) =>
  walls.map((w) => ({
    a: { x: w.a.x - dx, y: w.a.y - dy },
    b: { x: w.b.x - dx, y: w.b.y - dy },
    thicknessCm: w.thicknessCm,
  }));

describe('runDetection on the local sanity apartment', () => {
  const fx = sanityApartment();

  it('recovers the walls, their thickness, the joins and both door gaps', () => {
    const r = runDetection(inputFor(fx.image, fx.cmPerPx));
    expect(r.outcome).toBe('good');
    expect(r.failureReason).toBeNull();
    expect(r.walls).toHaveLength(6);

    const detected = r.walls.map((w) => ({ a: w.a, b: w.b, thicknessCm: w.thicknessCm }));
    expect(matchShare(fx.walls, detected, false)).toBeGreaterThanOrEqual(0.97);
    expect(matchShare(detected, fx.walls, true)).toBeGreaterThanOrEqual(0.97);

    for (const g of fx.walls) {
      const d = r.walls.find((w) => distToSeg({ x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 }, w.a, w.b) < 5);
      expect(d, 'a detected wall at the middle of each ground-truth wall').toBeDefined();
      expect(Math.abs((d as DetectedWall).thicknessCm - g.thicknessCm)).toBeLessThanOrEqual(
        Math.max(3, 0.3 * g.thicknessCm),
      );
    }
    expect(r.walls.every((w) => !w.danglingA && !w.danglingB)).toBe(true);
    expect(r.walls.every((w) => w.confidence >= 0.5)).toBe(true);
    expect(r.stats.dominantAngleDeg).toBeLessThan(0.5);
    expect(r.stats.binarization).toBe('otsu');
    expect(r.stats.largestCycleAreaM2).toBeGreaterThan(10);
    expect(r.mask?.toWorld.cmPerWorkPx).toBe(1.5);
  });

  it('suggests an opening for each gap, centred on it, with the gap width', () => {
    const r = runDetection(inputFor(fx.image, fx.cmPerPx));
    expect(r.openings).toHaveLength(2);
    for (const gt of fx.openings) {
      const o = r.openings.find((op) => {
        const w = r.walls.find((x) => x.tempId === op.wallTempId) as DetectedWall;
        const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const c = {
          x: w.a.x + ((w.b.x - w.a.x) / len) * op.offsetCm,
          y: w.a.y + ((w.b.y - w.a.y) / len) * op.offsetCm,
        };
        return Math.hypot(c.x - gt.centre.x, c.y - gt.centre.y) <= 15;
      });
      expect(o, 'a suggestion near the ground-truth opening').toBeDefined();
      expect(Math.abs((o?.widthCm ?? 0) - gt.widthCm)).toBeLessThanOrEqual(0.2 * gt.widthCm);
      expect(o?.guessedType).toBe('door');
    }
  });

  it('returns ABSOLUTE world cm: a non-zero ROI offset shifts every wall by roiPx * cmPerPx', () => {
    const base = runDetection(inputFor(fx.image, fx.cmPerPx));
    const roi = { x: 200, y: 150, width: fx.image.width, height: fx.image.height };
    const moved = runDetection({
      roiImage: fx.image,
      cmPerPx: fx.cmPerPx,
      params: { ...inputFor(fx.image, fx.cmPerPx).params, roiPx: roi },
    });
    expect(moved.walls).toHaveLength(base.walls.length);
    moved.walls.forEach((w, i) => {
      const b = base.walls[i] as DetectedWall;
      expect(w.a.x).toBeCloseTo(b.a.x + 200 * fx.cmPerPx, 6);
      expect(w.a.y).toBeCloseTo(b.a.y + 150 * fx.cmPerPx, 6);
      expect(w.b.x).toBeCloseTo(b.b.x + 200 * fx.cmPerPx, 6);
      expect(w.b.y).toBeCloseTo(b.b.y + 150 * fx.cmPerPx, 6);
    });
    expect(moved.mask?.toWorld.originCm).toEqual({ x: 300, y: 225 });
    // the offset is absolute, so the additive filter sees the walls where the document has them
    const existing = moved.walls.map((w, i) => ({
      id: `e${i}`,
      a: w.a,
      b: w.b,
      thicknessCm: w.thicknessCm,
      heightCm: 250,
      source: 'manual' as const,
      confidence: null,
      detectionRunId: null,
    }));
    const again = runDetection({
      roiImage: fx.image,
      cmPerPx: fx.cmPerPx,
      params: { ...inputFor(fx.image, fx.cmPerPx).params, roiPx: roi },
      existing: { walls: existing, openings: [] },
    });
    expect(again.walls).toHaveLength(0);
    expect(again.stats.droppedAsDuplicates).toBe(moved.walls.length);
  });

  it('resamples a finer scan and still reports world cm (0.75 cm/px with an offset ROI)', () => {
    const f = 2;
    const w = fx.image.width * f;
    const h = fx.image.height * f;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = ((Math.floor(y / f) * fx.image.width + Math.floor(x / f)) * 4) as number;
        data.set(fx.image.data.subarray(s, s + 4), (y * w + x) * 4);
      }
    }
    const fine: RgbaImage = { width: w, height: h, data };
    const roi = { x: 400, y: 300, width: w, height: h }; // fine-raster px
    const r = runDetection({
      roiImage: fine,
      cmPerPx: 0.75,
      params: { ...inputFor(fine, 0.75).params, roiPx: roi },
    });
    expect(r.outcome).toBe('good');
    const detected = shifted(r.walls, 400 * 0.75, 300 * 0.75);
    expect(matchShare(fx.walls, detected, false)).toBeGreaterThanOrEqual(0.95);
  });

  it('reports progress per stage and records timings with an injected clock', () => {
    const seen: StageName[] = [];
    let t = 0;
    const r = runDetection(inputFor(fx.image, fx.cmPerPx), {
      onProgress: (s) => seen.push(s),
      now: () => (t += 5),
    });
    expect(seen.slice(0, 4)).toEqual(['resample', 'binarize', 'consolidate', 'despeckle']);
    expect(seen).toContain('score');
    expect(r.timingsMs.binarize).toBe(5);
  });

  it('detects finely hatched walls (diagonal 1 px strokes about 3 cm apart inside a thin outline)', () => {
    const { width: w, height: h } = fx.image;
    const data = new Uint8ClampedArray(fx.image.data);
    const ink = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < w && y < h && fx.image.data[(y * w + x) * 4] === 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!ink(x, y)) continue;
        const border = !ink(x - 1, y) || !ink(x + 1, y) || !ink(x, y - 1) || !ink(x, y + 1);
        if (!border && (x + y) % 3 !== 0) data.set([255, 255, 255, 255], (y * w + x) * 4);
      }
    }
    const r = runDetection(inputFor({ width: w, height: h, data }, fx.cmPerPx));
    expect(r.outcome).not.toBe('failed');
    const detected = r.walls.map((x) => ({ a: x.a, b: x.b, thicknessCm: x.thicknessCm }));
    expect(matchShare(fx.walls, detected, false)).toBeGreaterThanOrEqual(0.9);
    expect(matchShare(detected, fx.walls, true)).toBeGreaterThanOrEqual(0.9);
  });

  it('keeps a wall that touches a dark shaded block of the same family (top-hat), and removes the block', () => {
    const { width: w, height: h } = fx.image;
    const data = new Uint8ClampedArray(fx.image.data);
    for (let y = 200; y < 330; y++) for (let x = 0; x < 94; x++) data.set([60, 60, 60, 255], (y * w + x) * 4);
    const r = runDetection(inputFor({ width: w, height: h, data }, fx.cmPerPx));
    expect(r.stats.overThickRemovedFraction).toBeGreaterThan(0.1);
    const detected = r.walls.map((x) => ({ a: x.a, b: x.b, thicknessCm: x.thicknessCm }));
    expect(matchShare(fx.walls, detected, false)).toBeGreaterThanOrEqual(0.9);
    // nothing detected inside the shaded block
    expect(r.walls.every((x) => Math.min(x.a.x, x.b.x) > 100 * 1.5 - 15)).toBe(true);
  });

  it('works with a wall colour sample instead of the gray path', () => {
    const coloured = new Uint8ClampedArray(fx.image.data);
    for (let i = 0; i < coloured.length; i += 4) {
      if (coloured[i] === 0) coloured.set([90, 60, 150], i); // walls purple, black clutter stays purple too
    }
    const img: RgbaImage = { ...fx.image, data: coloured };
    const r = runDetection(inputFor(img, fx.cmPerPx, { colorSamples: [[90, 60, 150]] }));
    expect(r.stats.binarization).toBe('color');
    expect(r.outcome).toBe('good');
  });
});

const failedOk = (r: DetectionResult): void => {
  expect(['good', 'partial', 'failed']).toContain(r.outcome);
  expect(Array.isArray(r.walls)).toBe(true);
  expect(Array.isArray(r.openings)).toBe(true);
  if (r.outcome === 'failed') {
    expect(r.failureReason).not.toBeNull();
    expect(r.suggestions).toContain('draw-manually');
  }
  for (const w of r.walls) {
    for (const v of [w.a.x, w.a.y, w.b.x, w.b.y, w.thicknessCm, w.confidence]) expect(Number.isFinite(v)).toBe(true);
  }
};

const solidImage = (w: number, h: number, rgba: [number, number, number, number]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};

describe('runDetection never throws (fuzz)', () => {
  it('returns failed for blank pages and 1 x 1 images', () => {
    for (const img of [
      solidImage(1, 1, [0, 0, 0, 255]),
      solidImage(1, 1, [255, 255, 255, 255]),
      solidImage(300, 200, [255, 255, 255, 255]),
      solidImage(300, 200, [0, 0, 0, 255]),
      solidImage(300, 200, [0, 0, 0, 0]),
      solidImage(2, 400, [0, 0, 0, 255]),
    ]) {
      const r = runDetection(inputFor(img, 1.5));
      failedOk(r);
      expect(r.outcome).toBe('failed');
    }
  });

  it('survives random noise at several sizes, densities and sensitivities', () => {
    const rnd = mulberry32(42);
    for (const [w, h, p] of [
      [64, 64, 0.5],
      [200, 150, 0.1],
      [300, 300, 0.9],
      [120, 500, 0.5],
    ] as const) {
      const img = solidImage(w, h, [255, 255, 255, 255]);
      for (let i = 0; i < w * h; i++) {
        const v = rnd() < p ? Math.floor(rnd() * 256) : 255;
        img.data.set([v, v, v, 255], i * 4);
      }
      for (const sensitivity of [-2, 0, 2] as const) failedOk(runDetection(inputFor(img, 1.5, { sensitivity })));
    }
  }, 30_000); // 12 full pipeline runs; CPU-bound, so give headroom when the whole workspace runs in parallel

  it('survives unreadable rasters and garbage parameters', () => {
    const good = solidImage(20, 20, [255, 255, 255, 255]);
    const cases: Array<() => DetectionResult> = [
      () => runDetection({ ...inputFor(good, 1.5), roiImage: { width: 0, height: 0, data: new Uint8ClampedArray(0) } }),
      () =>
        runDetection({ ...inputFor(good, 1.5), roiImage: { width: 20, height: 20, data: new Uint8ClampedArray(7) } }),
      () =>
        runDetection({ ...inputFor(good, 1.5), roiImage: { width: 2.5, height: 4, data: new Uint8ClampedArray(40) } }),
      () => runDetection({ ...inputFor(good, 1.5), cmPerPx: 0 }),
      () => runDetection({ ...inputFor(good, 1.5), cmPerPx: Number.NaN }),
      () => runDetection({ ...inputFor(good, 1.5), cmPerPx: -3 }),
      () => runDetection({ ...inputFor(good, 1.5), roiImage: undefined as unknown as RgbaImage }),
      () => runDetection({ ...inputFor(good, 1.5), params: undefined as never }),
      () =>
        runDetection(
          inputFor(good, 1.5, {
            minThicknessCm: Number.NaN,
            maxThicknessCm: -5,
            sensitivity: 99 as never,
            colorSamples: [[1, 2] as never, [Number.NaN, 0, 0], 'x' as never],
            roiPx: { x: Number.NaN, y: -50, width: 1e9, height: 0 },
          }),
        ),
      () => runDetection(inputFor(solidImage(50, 50, [0, 0, 0, 255]), 1e-9)),
      () => runDetection(inputFor(solidImage(50, 50, [0, 0, 0, 255]), 1e9)),
    ];
    for (const c of cases) failedOk(c());
    expect(cases[0]?.().failureReason).toBe('raster-unreadable');
  });

  it('never throws for random small images and parameters (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 90 }),
        fc.integer({ min: 1, max: 90 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.double({ min: 0.05, max: 40, noNaN: true }),
        fc.constantFrom(-2, -1, 0, 1, 2),
        fc.double({ min: 0, max: 300, noNaN: true }),
        (w, h, seed, cm, sensitivity, minT) => {
          const rnd = mulberry32(seed);
          const img = solidImage(w, h, [255, 255, 255, 255]);
          for (let i = 0; i < w * h * 4; i++)
            img.data[i] = rnd() < 0.3 ? Math.floor(rnd() * 256) : i % 4 === 3 ? 255 : 255;
          failedOk(runDetection(inputFor(img, cm, { sensitivity: sensitivity as -2, minThicknessCm: minT })));
          return true;
        },
      ),
      { numRuns: 60 },
    );
  });
});
