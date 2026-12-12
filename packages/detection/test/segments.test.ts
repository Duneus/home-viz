import { describe, expect, it } from 'vitest';
import { edt } from '../src/morph';
import {
  extractSegments,
  joinCorners,
  mergeAndBridge,
  type RawSegment,
  refineOrientation,
  scoreAndClassify,
  toWorld,
} from '../src/stages';
import { largestCycleAreaPx } from '../src/stages/score';
import { emptyMask, fillRect, grayFrom } from './helpers';

const seg = (
  id: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  t = 7,
  extra: Partial<RawSegment> = {},
): RawSegment => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessPx: t,
  thicknessCv: 0.05,
  support: 1,
  ...extra,
});
const white = grayFrom(400, 400, () => 255);

describe('extractSegments', () => {
  const bar = (): { mask: ReturnType<typeof emptyMask>; dt: ReturnType<typeof edt> } => {
    const mask = emptyMask(200, 60);
    fillRect(mask, 20, 26, 180, 33); // 7 px, horizontal
    return { mask, dt: edt(mask, 1) };
  };

  it('regularizes a slightly tilted polyline onto theta0 and extends free ends by T/2 inside the mask', () => {
    const { mask, dt } = bar();
    const points = Array.from({ length: 12 }, (_, i) => ({ x: 22 + i * 14, y: 29.5 + (i % 2 ? 0.3 : -0.2) }));
    const [s, ...rest] = extractSegments([{ points }], dt, mask, { T: 7, theta0Deg: 0, maxThicknessPx: 33 });
    expect(rest).toHaveLength(0);
    expect(s?.a.y).toBeCloseTo(s?.b.y as number, 9);
    expect(s?.a.x).toBeGreaterThanOrEqual(18.5); // 22 - T/2, clipped by the mask that starts at x = 20
    expect(s?.a.x).toBeLessThanOrEqual(21);
    expect(s?.b.x).toBeGreaterThan(176);
    expect(s?.thicknessPx).toBeGreaterThan(6.5);
    expect(s?.thicknessPx).toBeLessThan(7.6);
    expect(s?.support).toBeGreaterThan(0.95);
  });

  it('splits an L-shaped polyline at the bend (RDP epsilon 0.4 T)', () => {
    const mask = emptyMask(100, 100);
    fillRect(mask, 10, 10, 17, 90);
    fillRect(mask, 10, 83, 90, 90);
    const pts = [
      ...Array.from({ length: 77 }, (_, i) => ({ x: 13.5, y: 10.5 + i })),
      ...Array.from({ length: 76 }, (_, i) => ({ x: 14.5 + i, y: 86.5 })),
    ];
    const segs = extractSegments([{ points: pts, free: { start: false, end: false } }], edt(mask, 1), mask, {
      T: 7,
      theta0Deg: 0,
      maxThicknessPx: 33,
    });
    expect(segs).toHaveLength(2);
    expect(segs.map((s) => s.id)).toEqual([1, 2]);
  });

  it('drops segments thicker than the maximum instead of clamping them', () => {
    const mask = emptyMask(120, 80);
    fillRect(mask, 10, 10, 110, 60); // 50 px thick
    const dt = edt(mask, 1);
    const out = extractSegments(
      [{ points: Array.from({ length: 60 }, (_, i) => ({ x: 30.5 + i, y: 35.5 })) }],
      dt,
      mask,
      {
        T: 7,
        theta0Deg: 0,
        maxThicknessPx: 33,
      },
    );
    expect(out).toHaveLength(0);
  });

  it('keeps an unregularized direction when it is more than 3 degrees off the grid', () => {
    const mask = emptyMask(200, 200);
    for (let i = 0; i < 160; i++) fillRect(mask, 20 + i, 20 + Math.round(i * 0.3), 21 + i, 27 + Math.round(i * 0.3));
    const points = Array.from({ length: 160 }, (_, i) => ({ x: 20.5 + i, y: 23.5 + Math.round(i * 0.3) }));
    const [s] = extractSegments([{ points, free: { start: false, end: false } }], edt(mask, 1), mask, {
      T: 7,
      theta0Deg: 0,
      maxThicknessPx: 33,
    });
    const angle =
      (Math.atan2((s?.b.y as number) - (s?.a.y as number), (s?.b.x as number) - (s?.a.x as number)) * 180) / Math.PI;
    expect(angle).toBeGreaterThan(14);
    expect(angle).toBeLessThan(19);
  });

  it('refineOrientation reads the skew of long straight pieces', () => {
    const t = Math.tan((2 * Math.PI) / 180);
    const pts = Array.from({ length: 200 }, (_, i) => ({ x: i, y: 10 + i * t }));
    expect(refineOrientation([{ points: pts }], 0, 7)).toBeCloseTo(2, 0);
    expect(refineOrientation([], 1.25, 7)).toBe(1.25);
  });
});

describe('mergeAndBridge', () => {
  const opts = { T: 7, cmPerWorkPx: 1.5, gray: white };

  it('fuses a collinear pair across a 90 cm gap and records it as a suggested opening', () => {
    const { segments, gaps } = mergeAndBridge([seg(1, 20, 100, 140, 100), seg(2, 200, 100, 320, 100)], opts);
    expect(segments).toHaveLength(1);
    expect(segments[0]?.a.x).toBeCloseTo(20, 6);
    expect(segments[0]?.b.x).toBeCloseTo(320, 6);
    expect(segments[0]?.id).not.toBe(1);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.segId).toBe(segments[0]?.id);
    expect(gaps[0]?.p0.x).toBeCloseTo(140, 6);
    expect(gaps[0]?.p1.x).toBeCloseTo(200, 6);
    expect(gaps[0]?.guessedType).toBe('door');
  });

  it('fuses touching or overlapping collinear segments silently', () => {
    const { segments, gaps } = mergeAndBridge([seg(1, 20, 100, 140, 100), seg(2, 145, 100.8, 260, 100.8)], opts);
    expect(segments).toHaveLength(1);
    expect(gaps).toHaveLength(0);
  });

  it('leaves gaps outside 1.5 T and 50-250 cm alone, and refuses different thicknesses and offset lines', () => {
    const base = seg(1, 20, 100, 100, 100);
    for (const other of [
      seg(2, 130, 100, 250, 100), // gap 30 px = 45 cm
      seg(2, 100 + 200, 100, 400, 100), // gap 200 px = 300 cm
      seg(2, 190, 100, 300, 100, 14), // thicker wall in line
      seg(2, 190, 112, 300, 112), // parallel, 12 px off
    ]) {
      const r = mergeAndBridge([base, other], opts);
      expect(r.segments).toHaveLength(2);
      expect(r.gaps).toHaveLength(0);
    }
  });

  it('guesses a window when two thin dark lines run along the gap', () => {
    const g = grayFrom(400, 400, (x, y) => (x > 150 && x < 190 && (y === 97 || y === 103) ? 0 : 255));
    const r = mergeAndBridge([seg(1, 20, 100, 140, 100), seg(2, 200, 100, 320, 100)], { ...opts, gray: g });
    expect(r.gaps[0]?.guessedType).toBe('window');
  });

  it('bridges two gaps in one run (three segments)', () => {
    const r = mergeAndBridge([seg(1, 0, 50, 100, 50), seg(2, 170, 50, 260, 50), seg(3, 330, 50, 420, 50)], opts);
    expect(r.segments).toHaveLength(1);
    expect(r.gaps).toHaveLength(2);
  });
});

describe('joinCorners', () => {
  const o = { T: 7, cmPerWorkPx: 1.5 }; // R = max(7, 10) = 10 px

  it('moves both ends of an L to the exact centre-line intersection when they are 10 cm apart', () => {
    const { segments, joinedEnds } = joinCorners([seg(1, 20, 100, 195, 100), seg(2, 200, 106, 200, 300)], [], o);
    const a = segments[0] as RawSegment;
    const b = segments[1] as RawSegment;
    expect(a.b).toEqual(b.a);
    expect(a.b.x).toBeCloseTo(200, 6);
    expect(a.b.y).toBeCloseTo(100, 6);
    expect(joinedEnds.get(1)).toEqual({ a: false, b: true });
    expect(joinedEnds.get(2)).toEqual({ a: true, b: false });
  });

  it('attaches a T exactly onto the host centre-line and leaves the host untouched', () => {
    const host = seg(1, 20, 100, 400, 100);
    const stem = seg(2, 200, 106, 200, 300);
    const { segments, joinedEnds } = joinCorners([host, stem], [], o);
    expect(segments[0]).toEqual(host);
    expect(segments[1]?.a.x).toBe(200);
    expect(segments[1]?.a.y).toBeCloseTo(100, 9);
    expect(joinedEnds.get(2)?.a).toBe(true);
    expect(joinedEnds.get(1)).toEqual({ a: false, b: false });
  });

  it('trims an overshooting end back to the intersection', () => {
    const { segments } = joinCorners([seg(1, 20, 100, 400, 100), seg(2, 200, 94, 200, 300)], [], o);
    expect(segments[1]?.a.y).toBeCloseTo(100, 9);
  });

  it('puts three ends meeting near one point on one exact node', () => {
    const { segments } = joinCorners(
      [seg(1, 20, 100, 197, 100), seg(2, 203, 100, 400, 100.3), seg(3, 200.5, 106, 200, 300)],
      [],
      o,
    );
    const nodes = [segments[0]?.b, segments[1]?.a, segments[2]?.a] as Array<{ x: number; y: number }>;
    expect(nodes[1]).toEqual(nodes[0]);
    expect(nodes[2]).toEqual(nodes[0]);
  });

  it('prunes short segments that are not joined at both ends, together with their gaps', () => {
    const stub = seg(3, 300, 250, 300, 262); // 18 px = 27 cm
    const gap = { segId: 3, p0: { x: 300, y: 250 }, p1: { x: 300, y: 260 }, guessedType: 'door' as const };
    const { segments, gaps } = joinCorners([seg(1, 20, 100, 195, 100), seg(2, 200, 106, 200, 300), stub], [gap], o);
    expect(segments.map((s) => s.id)).toEqual([1, 2]);
    expect(gaps).toHaveLength(0);
  });

  it('keeps a wall joined at both ends and prunes a short one that dangles', () => {
    const { segments } = joinCorners(
      [seg(1, 0, 0, 200, 0), seg(2, 0, 200, 200, 200), seg(3, 100, 4, 100, 196), seg(4, 120, 4, 120, 14)],
      [],
      o,
    );
    expect(segments.map((s) => s.id)).toContain(3);
    expect(segments.map((s) => s.id)).not.toContain(4);
  });
});

describe('scoreAndClassify', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number, t = 7) => [
    seg(1, x0, y0, x1, y0, t),
    seg(2, x1, y0, x1, y1, t),
    seg(3, x1, y1, x0, y1, t),
    seg(4, x0, y1, x0, y0, t),
  ];
  const maskOf = (segs: RawSegment[]) => {
    const m = emptyMask(500, 500);
    for (const s of segs) {
      fillRect(
        m,
        Math.round(Math.min(s.a.x, s.b.x) - 3),
        Math.round(Math.min(s.a.y, s.b.y) - 3),
        Math.round(Math.max(s.a.x, s.b.x) + 4),
        Math.round(Math.max(s.a.y, s.b.y) + 4),
      );
    }
    return m;
  };
  const joinedAll = (segs: RawSegment[]) => new Map(segs.map((s) => [s.id, { a: true, b: true }]));

  it('classifies a closed 4 x 4 m room as good', () => {
    const segs = rect(50, 50, 316, 316);
    const r = scoreAndClassify({
      segments: segs,
      joined: joinedAll(segs),
      wallMask: maskOf(segs),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(r.outcome).toBe('good');
    expect(r.failureReason).toBeNull();
    expect(r.stats.largestCycleAreaM2).toBeCloseTo(15.9, 0);
    expect(r.stats.coverage).toBeGreaterThan(0.9);
    expect(r.confidence.get(1)).toBeGreaterThan(0.9);
  });

  it('is partial when the outline is not closed, with the red-endpoint hint', () => {
    const segs = rect(50, 50, 316, 316).slice(0, 3);
    const r = scoreAndClassify({
      segments: segs,
      joined: joinedAll(segs),
      wallMask: maskOf(segs),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(r.outcome).toBe('partial');
    expect(r.suggestions).toContain('outline-not-closed');
    expect(r.stats.largestCycleAreaM2).toBe(0);
  });

  it('is partial when a closed room is below 10 m2', () => {
    const segs = rect(50, 50, 200, 200);
    const r = scoreAndClassify({
      segments: segs,
      joined: joinedAll(segs),
      wallMask: maskOf(segs),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(r.outcome).toBe('partial');
  });

  it('fails with no-segments, low coverage and bad density, always suggesting manual drawing', () => {
    const none = scoreAndClassify({
      segments: [],
      joined: new Map(),
      wallMask: emptyMask(10, 10),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0.4,
    });
    expect(none.outcome).toBe('failed');
    expect(none.failureReason).toBe('no-segments');
    expect(none.suggestions).toEqual(expect.arrayContaining(['draw-manually', 'pick-wall-colour']));

    const segs = rect(50, 50, 316, 316);
    const crowded = maskOf(segs);
    fillRect(crowded, 0, 400, 500, 500); // lots of mask that no segment explains
    const low = scoreAndClassify({
      segments: segs,
      joined: joinedAll(segs),
      wallMask: crowded,
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(low.failureReason).toBe('low-coverage');
    expect(low.suggestions).toContain('draw-manually');

    const dense: RawSegment[] = Array.from({ length: 60 }, (_, i) => seg(i + 1, 10, 10 + i * 6, 120, 10 + i * 6));
    const d = scoreAndClassify({
      segments: dense,
      joined: joinedAll(dense),
      wallMask: maskOf(dense),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(d.failureReason).toBe('density');
    expect(d.suggestions).toContain('draw-manually');
  });

  it('suggests picking the wall colour when the top-hat removed a lot (R-19)', () => {
    const segs = rect(50, 50, 316, 316).slice(0, 3);
    const r = scoreAndClassify({
      segments: segs,
      joined: joinedAll(segs),
      wallMask: maskOf(segs),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0.3,
    });
    expect(r.suggestions).toContain('pick-wall-colour');
  });

  it('penalizes ragged thickness and very short walls in the confidence', () => {
    const ragged = scoreAndClassify({
      segments: [seg(1, 0, 0, 200, 0, 7, { thicknessCv: 0.8 })],
      joined: new Map(),
      wallMask: emptyMask(10, 10),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(ragged.confidence.get(1)).toBeLessThan(0.5);
    const short = scoreAndClassify({
      segments: [seg(1, 0, 0, 10, 0)],
      joined: new Map(),
      wallMask: emptyMask(10, 10),
      cmPerWorkPx: 1.5,
      overThickRemovedFraction: 0,
    });
    expect(short.confidence.get(1)).toBeLessThan(0.5);
  });

  it('finds the largest face of a planar graph with a tee-split host', () => {
    const segs = [...rect(0, 0, 300, 200), seg(5, 150, 0, 150, 200)]; // partition ends exactly on the walls
    const area = largestCycleAreaPx(segs);
    expect(area).toBeCloseTo(150 * 200, 0);
  });
});

describe('toWorld', () => {
  it('maps px to world cm with the ROI origin and projects gaps onto the final segment', () => {
    const segments = [seg(7, 100, 50, 300, 50, 8), seg(9, 10, 10, 10, 90, 4)];
    const out = toWorld({
      segments,
      joinedEnds: new Map([
        [7, { a: true, b: false }],
        [9, { a: false, b: false }],
      ]),
      confidence: new Map([
        [7, 0.9],
        [9, 0.3],
      ]),
      gaps: [
        { segId: 7, p0: { x: 150, y: 50 }, p1: { x: 210, y: 50.5 }, guessedType: 'window' },
        { segId: 99, p0: { x: 0, y: 0 }, p1: { x: 5, y: 0 }, guessedType: 'door' },
      ],
      map: { cmPerWorkPx: 2, originCm: { x: 1000, y: 500 } },
    });
    expect(out.walls[0]).toEqual({
      tempId: 'w0',
      a: { x: 1200, y: 600 },
      b: { x: 1600, y: 600 },
      thicknessCm: 16,
      confidence: 0.9,
      danglingA: false,
      danglingB: true,
    });
    expect(out.walls[1]?.tempId).toBe('w1');
    expect(out.openings).toHaveLength(1);
    expect(out.openings[0]).toMatchObject({ wallTempId: 'w0', guessedType: 'window', widthCm: expect.closeTo(120, 0) });
    expect(out.openings[0]?.offsetCm).toBeCloseTo((180 - 100) * 2, 6); // gap midpoint x = 180 px, wall starts at 100
  });
});

describe('joinCorners: end-gap bridge (door next to a corner)', () => {
  const o = { T: 7, cmPerWorkPx: 1.5 };
  // wall W (y = 100, 7 px thick) from x = 20 to 200, wall P (x = 264, 8 px thick) crossing it 60 px (90 cm) further
  const W = (): RawSegment => seg(1, 20, 100, 200, 100, 7);
  const P = (): RawSegment => seg(2, 264, 0, 264, 300, 8);
  const other = (): RawSegment => seg(3, 20, 100, 20, 300, 7); // keeps W attached to the structure at its far end
  const maskWith = (extra?: (m: ReturnType<typeof emptyMask>) => void) => {
    const m = emptyMask(400, 400);
    fillRect(m, 20, 97, 201, 104); // W
    fillRect(m, 260, 0, 268, 300); // P
    fillRect(m, 17, 100, 24, 300); // the third wall
    extra?.(m);
    return m;
  };

  it('extends W to P and suggests the doorway when the jamb is 0 cm from the face of P', () => {
    const { segments, gaps, joinedEnds } = joinCorners([W(), P(), other()], [], { ...o, mask: maskWith() });
    const w = segments.find((s) => s.id === 1) as RawSegment;
    expect(w.b.x).toBeCloseTo(264, 9);
    expect(w.b.y).toBeCloseTo(100, 9);
    expect(joinedEnds.get(1)?.b).toBe(true);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.segId).toBe(1);
    expect(gaps[0]?.p0.x).toBeCloseTo(200, 6);
    expect(gaps[0]?.p1.x).toBeCloseTo(260, 6); // the face of P, not its centre-line
  });

  it('does the same with a 10 cm (7 px) stub of wall between the jamb and P, and with a light mask there', () => {
    const mask = maskWith((m) => fillRect(m, 253, 97, 260, 104)); // the stub, merged into P's band in the mask
    const { segments, gaps } = joinCorners([W(), P(), other()], [], { ...o, mask });
    expect((segments.find((s) => s.id === 1) as RawSegment).b.x).toBeCloseTo(264, 9);
    expect(gaps).toHaveLength(1);
  });

  it('leaves the end alone when the gap is filled with mask, too short, too long, or the wall is a loose stroke', () => {
    const filled = maskWith((m) => fillRect(m, 200, 97, 260, 104));
    expect(joinCorners([W(), P(), other()], [], { ...o, mask: filled }).gaps).toHaveLength(0);
    // P 30 cm (20 px) away: that is a join, not a doorway
    const near = joinCorners([W(), seg(2, 215, 0, 215, 300, 8), other()], [], { ...o, mask: maskWith() });
    expect(near.gaps).toHaveLength(0);
    // P 300 cm away
    const far = joinCorners([W(), seg(2, 420, 0, 420, 300, 8), other()], [], { ...o, mask: maskWith() });
    expect(far.gaps).toHaveLength(0);
    // W attached to nothing at its other end
    expect(joinCorners([W(), P()], [], { ...o, mask: maskWith() }).gaps).toHaveLength(0);
  });
});
