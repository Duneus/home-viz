import { describe, expect, it } from 'vitest';
import {
  computeWallGeometry,
  doorSwing,
  fitOpening,
  MIN_OPENING_GAP_CM,
  type Opening,
  pointOnWall,
  refitOpenings,
} from '../src';
import { fixtureDoc } from '../src/testing';
import { expectPoint, wall } from './support';

const op = (id: string, offsetCm: number, widthCm: number, over: Partial<Opening> = {}): Opening => ({
  id,
  wallId: 'w',
  type: 'door',
  status: 'confirmed',
  offsetCm,
  widthCm,
  heightCm: 205,
  sillCm: 0,
  hinge: 'start',
  swing: 'left',
  guessedType: null,
  ...over,
});

const SPAN = { startCm: 6, endCm: 294 };

describe('fitOpening', () => {
  it('leaves an opening that fits exactly as it is', () => {
    expect(fitOpening(op('a', 150, 80), SPAN, [])).toEqual({ offsetCm: 150, widthCm: 80 });
  });

  it('clamps into the clear span by shrinking (R-24, R-25)', () => {
    // [240, 320] -> [240, 294]
    expect(fitOpening(op('a', 280, 80), SPAN, [])).toEqual({ offsetCm: 267, widthCm: 54 });
    // [-30, 50] -> [6, 50]
    expect(fitOpening(op('a', 10, 80), SPAN, [])).toEqual({ offsetCm: 28, widthCm: 44 });
  });

  it('keeps at least 5 cm to a neighbour', () => {
    const neighbour = op('n', 60, 80); // [20, 100]
    // wants [90, 170] -> must start at 105
    const fit = fitOpening(op('a', 130, 80), SPAN, [neighbour]);
    expect(fit).toEqual({ offsetCm: 137.5, widthCm: 65 });
    expect((fit?.offsetCm ?? 0) - (fit?.widthCm ?? 0) / 2 - 100).toBeGreaterThanOrEqual(MIN_OPENING_GAP_CM);
  });

  it('ignores itself among the neighbours', () => {
    const self = op('a', 150, 80);
    expect(fitOpening(self, SPAN, [self])).toEqual({ offsetCm: 150, widthCm: 80 });
  });

  it('picks the larger free side when a neighbour sits in the middle', () => {
    const neighbour = op('n', 150, 40); // forbidden [125, 175]
    const fit = fitOpening(op('a', 160, 150), SPAN, [neighbour]); // wants [85, 235]
    // left free [6, 125] overlap 40, right free [175, 294] overlap 60
    expect(fit).toEqual({ offsetCm: 205, widthCm: 60 });
  });

  it('returns null with no room at all', () => {
    expect(fitOpening(op('a', 400, 80), SPAN, [])).toBeNull();
  });

  it('keeps a shrunk result of 34 cm but not one of 29 cm (R-25)', () => {
    expect(fitOpening(op('a', 300, 80), SPAN, [])).toEqual({ offsetCm: 277, widthCm: 34 });
    expect(fitOpening(op('a', 305, 80), SPAN, [])).toBeNull();
  });

  it('an opening narrower than 30 cm that needs no shrinking is kept', () => {
    expect(fitOpening(op('a', 100, 20), SPAN, [])).toEqual({ offsetCm: 100, widthCm: 20 });
  });

  it('no room in an empty clear span', () => {
    expect(fitOpening(op('a', 10, 40), { startCm: 10, endCm: 10 }, [])).toBeNull();
  });
});

describe('refitOpenings', () => {
  it('shrinks and deletes after the wall got shorter (R-25) and reports ids', () => {
    const doc = fixtureDoc.empty();
    doc.walls.w = wall('w', { x: 0, y: 0 }, { x: 300, y: 0 }, 12);
    doc.openings.keep = op('keep', 60, 80);
    doc.openings.shrink = op('shrink', 270, 80); // [230, 310] vs end 300
    doc.openings.gone = op('gone', 299, 40); // beyond / < 30 after clamp
    const report = refitOpenings(doc);
    expect(report.shrunkOpeningIds).toEqual(['shrink']);
    expect(report.deletedOpeningIds).toEqual(['gone']);
    expect(doc.openings.shrink).toMatchObject({ offsetCm: 265, widthCm: 70 });
    expect(doc.openings.gone).toBeUndefined();
    expect(doc.openings.keep).toMatchObject({ offsetCm: 60, widthCm: 80 });
    // idempotent
    expect(refitOpenings(doc)).toEqual({ shrunkOpeningIds: [], deletedOpeningIds: [] });
  });

  it('uses the joined walls: a thick neighbour at the end narrows the clear span', () => {
    const doc = fixtureDoc.empty();
    doc.walls.w = wall('w', { x: 0, y: 0 }, { x: 300, y: 0 }, 12);
    doc.walls.n = wall('n', { x: 300, y: 0 }, { x: 300, y: 200 }, 60);
    doc.openings.a = op('a', 260, 60); // [230, 290], clear end = 270
    const report = refitOpenings(doc, ['w']);
    expect(report.shrunkOpeningIds).toEqual(['a']);
    expect(doc.openings.a).toMatchObject({ offsetCm: 250, widthCm: 40 });
  });

  it('restricts to the given walls and resolves overlaps in favour of the earlier opening', () => {
    const doc = fixtureDoc.empty();
    doc.walls.w = wall('w', { x: 0, y: 0 }, { x: 400, y: 0 }, 12);
    doc.walls.v = wall('v', { x: 0, y: 50 }, { x: 400, y: 50 }, 12);
    doc.openings.a = op('a', 100, 80);
    doc.openings.b = op('b', 150, 80, { wallId: 'w' }); // overlaps a
    doc.openings.c = op('c', 500, 80, { wallId: 'v' });
    expect(refitOpenings(doc, ['w']).deletedOpeningIds).toEqual([]);
    expect(doc.openings.a).toMatchObject({ offsetCm: 100, widthCm: 80 });
    expect(doc.openings.b).toMatchObject({ offsetCm: 167.5, widthCm: 45 }); // [145, 190]: starts 5 cm after a
    expect(doc.openings.c?.offsetCm).toBe(500); // wall v not requested
  });
});

describe('pointOnWall and doorSwing', () => {
  const w = wall('w', { x: 0, y: 0 }, { x: 100, y: 0 }, 10);

  it('left is the visual left (up on screen) for a wall pointing right', () => {
    expect(pointOnWall(w, 30)).toEqual({ x: 30, y: 0 });
    expectPoint(pointOnWall(w, 30, 'left'), { x: 30, y: -5 });
    expectPoint(pointOnWall(w, 30, 'right'), { x: 30, y: 5 });
  });

  const swing = (o: Opening) => doorSwing(computeWallGeometry({ w }, { [o.id]: o }), w, o);

  it('hinge at start, swing left: hinge on the left face at the near jamb, arc from along the wall to the left', () => {
    const s = swing(op('d', 50, 80)); // [10, 90]
    expect(s.hinge).toEqual({ x: 10, y: -5 });
    expect(s.radiusCm).toBe(80);
    expect(s.closedDir).toEqual({ x: 1, y: 0 });
    expect(s.openDir).toEqual({ x: 0, y: -1 });
    expect(s.sector).toHaveLength(17);
    expect(s.sector[0]).toEqual(s.hinge);
    const arc = s.sector.slice(1);
    expectPoint(arc[0] as { x: number; y: number }, { x: 90, y: -5 });
    expectPoint(arc[15] as { x: number; y: number }, { x: 10, y: -85 });
    for (const p of arc) expect(Math.hypot(p.x - 10, p.y + 5)).toBeCloseTo(80, 6);
  });

  it('hinge at end, swing right', () => {
    const s = swing(op('d', 50, 80, { hinge: 'end', swing: 'right' }));
    expect(s.hinge).toEqual({ x: 90, y: 5 });
    expectPoint(s.closedDir, { x: -1, y: 0 });
    expectPoint(s.openDir, { x: 0, y: 1 });
    const arc = s.sector.slice(1);
    expectPoint(arc[0] as { x: number; y: number }, { x: 10, y: 5 });
    expectPoint(arc[15] as { x: number; y: number }, { x: 90, y: 85 });
  });

  it('the sector approximates a quarter disc and lies on the swing side only', () => {
    const s = swing(op('d', 50, 80));
    let area = 0;
    for (let i = 0; i < s.sector.length; i++) {
      const p = s.sector[i] as { x: number; y: number };
      const q = s.sector[(i + 1) % s.sector.length] as { x: number; y: number };
      area += p.x * q.y - q.x * p.y;
    }
    expect(Math.abs(area / 2)).toBeGreaterThan(0.99 * ((Math.PI * 80 * 80) / 4));
    expect(Math.abs(area / 2)).toBeLessThan((Math.PI * 80 * 80) / 4);
    for (const p of s.sector) expect(p.y).toBeLessThanOrEqual(-5 + 1e-9);
  });

  it('works for a wall running up the screen', () => {
    const up = wall('w', { x: 0, y: 100 }, { x: 0, y: 0 }, 10);
    const o = op('d', 50, 80);
    const s = doorSwing(computeWallGeometry({ w: up }, { d: o }), up, o);
    // d = (0,-1), left normal = (-1, 0): hinge on the left face (x = -5) at y = 90
    expect(s.hinge).toEqual({ x: -5, y: 90 });
    expectPoint(s.openDir, { x: -1, y: 0 });
  });
});
