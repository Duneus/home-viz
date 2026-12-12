import { buildTopology, type Opening, type Wall } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import { type DetectedWall, type DetectionResult, filterAgainstExisting, type SuggestedOpening } from '../src';

const existingWall = (id: string, ax: number, ay: number, bx: number, by: number, t = 10): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm: t,
  heightCm: 250,
  source: 'manual',
  confidence: null,
  detectionRunId: null,
});
const proposal = (tempId: string, ax: number, ay: number, bx: number, by: number, t = 10): DetectedWall => ({
  tempId,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm: t,
  confidence: 0.9,
  danglingA: true,
  danglingB: true,
});
const resultOf = (walls: DetectedWall[], openings: SuggestedOpening[] = [], T = 10): DetectionResult => ({
  outcome: 'good',
  failureReason: null,
  walls,
  openings,
  suggestions: [],
  stats: {
    coverage: 1,
    densityMPerM2: 1,
    largestCycleAreaM2: 20,
    typicalThicknessCm: T,
    dominantAngleDeg: 0,
    binarization: 'otsu',
    overThickRemovedFraction: 0,
    droppedAsDuplicates: 0,
  },
  mask: null,
  timingsMs: {},
});
const none = { walls: [] as Wall[], openings: [] as Opening[] };

describe('filterAgainstExisting (R-20)', () => {
  it('drops a proposal that lies on an existing wall, with its openings, and counts it', () => {
    const r = resultOf(
      [proposal('w0', 0, 3, 500, 3), proposal('w1', 0, 200, 500, 200)],
      [{ tempId: 'o0', wallTempId: 'w0', offsetCm: 250, widthCm: 90, guessedType: 'door' }],
    );
    const out = filterAgainstExisting(r, { walls: [existingWall('e0', 0, 0, 500, 0)], openings: [] });
    expect(out.walls.map((w) => w.tempId)).toEqual(['w1']);
    expect(out.openings).toHaveLength(0);
    expect(out.stats.droppedAsDuplicates).toBe(1);
  });

  it('keeps a proposal that overlaps an existing wall over less than half of its length', () => {
    const out = filterAgainstExisting(resultOf([proposal('w0', 400, 0, 1000, 0)]), {
      walls: [existingWall('e0', 0, 0, 500, 0)],
      openings: [],
    });
    expect(out.walls).toHaveLength(1);
    expect(out.stats.droppedAsDuplicates).toBe(0);
  });

  it('joins an endpoint 10 cm short of an existing endpoint EXACTLY onto it, and never moves the existing wall', () => {
    const e = existingWall('e0', 0, 0, 300, 0);
    const before = structuredClone(e);
    const out = filterAgainstExisting(resultOf([proposal('w0', 310, 0, 310, 400)]), { walls: [e], openings: [] });
    expect(out.walls[0]?.a).toEqual({ x: 300, y: 0 });
    expect(out.walls[0]?.b).toEqual({ x: 310, y: 400 });
    expect(out.walls[0]?.danglingA).toBe(false);
    expect(out.walls[0]?.danglingB).toBe(true);
    expect(e).toEqual(before);
  });

  it('extends or trims an endpoint 10 cm from an existing centre-line onto it (tee, exact)', () => {
    const host = existingWall('e0', 0, 0, 500, 0);
    const short = filterAgainstExisting(resultOf([proposal('w0', 200, 10, 200, 400)]), { walls: [host], openings: [] });
    expect(short.walls[0]?.a).toEqual({ x: 200, y: 0 });
    expect(short.walls[0]?.danglingA).toBe(false);
    const over = filterAgainstExisting(resultOf([proposal('w0', 200, -10, 200, 400)]), { walls: [host], openings: [] });
    expect(over.walls[0]?.a.y).toBeCloseTo(0, 9);
  });

  it('moves coincident proposal ends together so a proposed corner survives a snap', () => {
    const host = existingWall('e0', 0, 0, 500, 0);
    const out = filterAgainstExisting(resultOf([proposal('w0', 200, 8, 200, 400), proposal('w1', 200, 8, 600, 8)]), {
      walls: [host],
      openings: [],
    });
    expect(out.walls[0]?.a).toEqual(out.walls[1]?.a);
    expect(out.walls[0]?.a.y).toBeCloseTo(0, 9);
  });

  it('does not touch endpoints farther than max(T, 15 cm) from anything', () => {
    const out = filterAgainstExisting(resultOf([proposal('w0', 330, 0, 330, 400)]), {
      walls: [existingWall('e0', 0, 0, 300, 0)],
      openings: [],
    });
    expect(out.walls[0]?.a).toEqual({ x: 330, y: 0 });
    expect(out.walls[0]?.danglingA).toBe(true);
  });

  it('re-bases a suggested opening when its wall start is trimmed, and drops one that falls off the wall', () => {
    const host = existingWall('e0', 0, 0, 500, 0);
    const r = resultOf(
      [proposal('w0', 200, -12, 200, 388)],
      [
        { tempId: 'o0', wallTempId: 'w0', offsetCm: 100, widthCm: 80, guessedType: 'door' },
        { tempId: 'o1', wallTempId: 'w0', offsetCm: 6, widthCm: 80, guessedType: 'door' },
      ],
    );
    const out = filterAgainstExisting(r, { walls: [host], openings: [] });
    expect(out.walls[0]?.a.y).toBeCloseTo(0, 9);
    expect(out.openings).toHaveLength(1);
    expect(out.openings[0]?.offsetCm).toBeCloseTo(88, 6); // wall start trimmed by 12 cm, opening keeps its place
  });

  it('drops a suggested opening where an existing wall already has one', () => {
    const e = existingWall('e0', 0, 0, 1000, 0);
    const existingOpening: Opening = {
      id: 'op',
      wallId: 'e0',
      type: 'door',
      status: 'confirmed',
      offsetCm: 650,
      widthCm: 90,
      heightCm: 205,
      sillCm: 0,
      hinge: 'start',
      swing: 'left',
      guessedType: null,
    };
    const r = resultOf(
      [proposal('w0', 400, -30, 900, 30)],
      [{ tempId: 'o0', wallTempId: 'w0', offsetCm: 250, widthCm: 80, guessedType: 'door' }],
    );
    // the proposal is not a duplicate (it diverges), but its opening sits inside the existing one
    const out = filterAgainstExisting(r, { walls: [e], openings: [existingOpening] });
    expect(out.walls).toHaveLength(1);
    expect(out.openings).toHaveLength(0);
  });

  it('is a no-op for an empty document and does not mutate its input', () => {
    const r = resultOf([proposal('w0', 0, 0, 100, 0)]);
    const copy = structuredClone(r);
    const out = filterAgainstExisting(r, none);
    expect(r).toEqual(copy);
    expect(out.walls[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, danglingA: true, danglingB: true });
  });

  it('hands the domain exact node / tee joins (buildTopology)', () => {
    const host = existingWall('e0', 0, 0, 500, 0);
    const tail = existingWall('e1', 700, 0, 1000, 0);
    const out = filterAgainstExisting(
      resultOf([proposal('w0', 200, 10, 200, 400), proposal('w1', 510, 0, 690, 0)]),
      { walls: [host, tail], openings: [] },
    );
    const rec: Record<string, Wall> = { e0: host, e1: tail };
    for (const w of out.walls) rec[w.tempId] = { ...host, id: w.tempId, a: w.a, b: w.b, thicknessCm: w.thicknessCm };
    const topo = buildTopology(rec);
    expect(topo.ends.w0?.a.kind).toBe('tee');
    expect(topo.ends.w1?.a.kind).toBe('node');
    expect(topo.ends.w1?.b.kind).toBe('node');
    expect(out.walls.map((w) => [w.danglingA, w.danglingB])).toEqual([
      [false, true],
      [false, false],
    ]);
  });
});
