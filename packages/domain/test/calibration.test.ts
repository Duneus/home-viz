import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Calibration,
  calibrationWarnings,
  cmPerPx,
  DomainError,
  type Id,
  type Placement,
  type ProjectDoc,
  rasterToWorld,
  rescaleDocument,
  rescalePercentLabel,
  setCalibration,
  type Wall,
  WORLD_EXTENT_CM,
  worldToRaster,
} from '../src';
import { assertDocInvariants, fixtureDoc, mixedOpSequence } from '../src/testing';
import { FC_RUNS, PROP_TIMEOUT_MS } from './support';

const cal = (pxLength: number, lengthCm: number): Calibration => ({
  p1: { x: 100, y: 100 },
  p2: { x: 100 + pxLength, y: 100 },
  lengthCm,
});

/** The apartment's walls and openings with the two furnished layouts of the layout fixture. */
function furnishedApartment(): ProjectDoc {
  const doc = fixtureDoc.twoLayouts();
  const apartment = fixtureDoc.apartment();
  doc.walls = apartment.walls;
  doc.openings = apartment.openings;
  doc.calibration = cal(600, 500);
  return doc;
}

function code(fn: () => void): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return undefined;
}

const wallOf = (doc: ProjectDoc, id: Id): Wall => doc.walls[id] as Wall;

describe('calibration maths (R-11, R-12)', () => {
  it('500 cm over 600 px is 0.8333 cm per px, and a 600 px line measures 500 cm', () => {
    const s = cmPerPx(cal(600, 500));
    expect(s).toBeCloseTo(500 / 600, 12);
    expect(600 * s).toBeCloseTo(500, 9);
  });

  it('rasterToWorld and worldToRaster are inverse', () => {
    const p = { x: 123.5, y: 77.25 };
    const back = worldToRaster(rasterToWorld(p, 0.8333), 0.8333);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
    expect(rasterToWorld({ x: 10, y: 20 }, 2)).toEqual({ x: 20, y: 40 });
  });

  it('warns about a line shorter than 50 px', () => {
    const raster = { widthPx: 2000, heightPx: 1500 };
    expect(calibrationWarnings(cal(49.9, 100), raster)).toContain('short-line');
    expect(calibrationWarnings(cal(50, 100), raster)).not.toContain('short-line');
  });

  it('warns about a plan under 2 m or over 100 m on its longest side', () => {
    const raster = { widthPx: 2000, heightPx: 1000 };
    expect(calibrationWarnings(cal(600, 500), raster)).toEqual([]); // 2000 px * 0.833 = 16.7 m
    expect(calibrationWarnings(cal(600, 0.5), raster)).toEqual(['unusual-scale']); // 1.7 cm
    expect(calibrationWarnings(cal(600, 5), raster)).toEqual(['unusual-scale']); // 16.7 cm
    expect(calibrationWarnings(cal(600, 4000), raster)).toEqual(['unusual-scale']); // 13 333 cm
    expect(calibrationWarnings(cal(600, 3000), raster)).toEqual([]); // 10 000 cm exactly
    expect(calibrationWarnings(cal(10, 5000), raster)).toEqual(['short-line', 'unusual-scale']);
  });

  it('labels the change with one decimal', () => {
    expect(rescalePercentLabel(1.073)).toBe('grows by 7.3 %');
    expect(rescalePercentLabel(0.98)).toBe('shrinks by 2.0 %');
    expect(rescalePercentLabel(1.00001)).toBe('stays the same');
    expect(rescalePercentLabel(2)).toBe('grows by 100.0 %');
  });
});

describe('setCalibration', () => {
  it('the first calibration only stores the line and changes nothing else', () => {
    const doc = fixtureDoc.lRoom();
    const before = structuredClone(doc.walls);
    expect(setCalibration(doc, cal(600, 500))).toBeNull();
    expect(doc.calibration).toEqual(cal(600, 500));
    expect(doc.walls).toEqual(before);
  });

  it('rejects a zero-length line, a non-positive or non-finite length and non-finite points', () => {
    const doc = fixtureDoc.empty();
    expect(code(() => setCalibration(doc, cal(0, 500)))).toBe('INVALID_ARGUMENT');
    expect(code(() => setCalibration(doc, cal(600, 0)))).toBe('INVALID_ARGUMENT');
    expect(code(() => setCalibration(doc, cal(600, -5)))).toBe('INVALID_ARGUMENT');
    expect(code(() => setCalibration(doc, cal(600, Number.NaN)))).toBe('INVALID_ARGUMENT');
    expect(code(() => setCalibration(doc, { ...cal(600, 500), p2: { x: Number.NaN, y: 0 } }))).toBe('INVALID_ARGUMENT');
    expect(doc.calibration).toBeNull();
  });

  it('a recalibration rescales by k = s_new / s_old and reports it', () => {
    const doc = fixtureDoc.lRoom();
    doc.calibration = cal(600, 500);
    const report = setCalibration(doc, cal(600, 550)); // 10 % larger
    expect(report?.k).toBeCloseTo(1.1, 12);
    expect(wallOf(doc, 'w1').b.x).toBeCloseTo(440, 9);
    expect(doc.calibration).toEqual(cal(600, 550));
  });

  it('a refused recalibration changes nothing, not even the calibration', () => {
    const doc = fixtureDoc.lRoom();
    doc.calibration = cal(600, 500);
    const before = structuredClone(doc);
    expect(code(() => setCalibration(doc, cal(600, 500 * 1e6)))).toBe('OUT_OF_WORLD');
    expect(doc).toEqual(before);
  });
});

describe('rescaleDocument (R-13)', () => {
  it('scales walls, thickness, opening offsets and widths, the default thickness and every layout; heights never scale', () => {
    const doc = furnishedApartment();
    doc.settings.defaultWallThicknessCm = 12;
    const before = structuredClone(doc);
    const report = rescaleDocument(doc, 1.5);

    expect(report.k).toBe(1.5);
    expect(report.droppedWallIds).toEqual([]);
    expect(report.clampedWallIds).toEqual([]);
    for (const [id, w] of Object.entries(before.walls)) {
      const after = wallOf(doc, id);
      expect(after.a.x).toBeCloseTo(w.a.x * 1.5, 9);
      expect(after.b.y).toBeCloseTo(w.b.y * 1.5, 9);
      expect(after.thicknessCm).toBeCloseTo(w.thicknessCm * 1.5, 9);
      expect(after.heightCm).toBe(w.heightCm);
    }
    for (const [id, o] of Object.entries(before.openings)) {
      const after = doc.openings[id];
      expect(after?.offsetCm).toBeCloseTo(o.offsetCm * 1.5, 9);
      expect(after?.widthCm).toBeCloseTo(o.widthCm * 1.5, 9);
      expect(after?.heightCm).toBe(o.heightCm);
      expect(after?.sillCm).toBe(o.sillCm);
    }
    expect(doc.settings.defaultWallThicknessCm).toBeCloseTo(18, 9);
    expect(doc.settings.defaultWallHeightCm).toBe(before.settings.defaultWallHeightCm);

    const layouts = new Set(Object.values(doc.placements).map((p) => p.layoutId));
    expect(layouts.size).toBe(2);
    for (const [id, p] of Object.entries(before.placements)) {
      const after = doc.placements[id] as Placement;
      expect(after.xCm).toBeCloseTo(p.xCm * 1.5, 9);
      expect(after.yCm).toBeCloseTo(p.yCm * 1.5, 9);
      expect(after.widthCm).toBe(p.widthCm);
      expect(after.depthCm).toBe(p.depthCm);
      expect(after.heightCm).toBe(p.heightCm);
      expect(after.elevationCm).toBe(p.elevationCm);
    }
    assertDocInvariants(doc);
  });

  it('clamps thickness to [2, 100] and reports the clamped walls', () => {
    const doc = fixtureDoc.apartment(); // outer t = 20, inner t = 10
    const grown = structuredClone(doc);
    expect(rescaleDocument(grown, 6).clampedWallIds).toEqual(['bottom', 'left', 'right', 'top']);
    expect(wallOf(grown, 'top').thicknessCm).toBe(100); // 120 clamped
    expect(wallOf(grown, 'h1').thicknessCm).toBe(60);
    const shrunk = structuredClone(doc);
    const report = rescaleDocument(shrunk, 0.1);
    const inner = Object.values(doc.walls).filter((w) => w.thicknessCm === 10).length;
    expect(report.clampedWallIds.length).toBe(inner - report.droppedWallIds.length);
    expect(wallOf(shrunk, 'top').thicknessCm).toBeCloseTo(2, 9);
    expect(shrunk.settings.defaultWallThicknessCm).toBe(2);
    assertDocInvariants(grown);
    assertDocInvariants(shrunk);
  });

  it('deletes walls that become shorter than 1 cm together with their openings, and reports both', () => {
    const doc = fixtureDoc.apartment(); // p2 is 80 cm long, c2 100 cm
    const before = Object.keys(doc.walls).length;
    doc.walls.p2 = { ...wallOf(doc, 'p2'), b: { x: 150, y: 425 } }; // 5 cm
    doc.openings.tiny = {
      ...(doc.openings['win-3'] as NonNullable<ProjectDoc['openings'][string]>),
      id: 'tiny',
      wallId: 'p2',
      offsetCm: 2.5,
      widthCm: 3,
    };
    const report = rescaleDocument(doc, 0.1);
    expect(report.droppedWallIds).toContain('p2');
    expect(report.droppedWallIds).not.toContain('top');
    expect(doc.walls.p2).toBeUndefined();
    expect(report.deletedOpeningIds).toContain('tiny');
    expect(doc.openings.tiny).toBeUndefined();
    expect(Object.keys(doc.walls).length).toBe(before - report.droppedWallIds.length);
    assertDocInvariants(doc);
  });

  it('re-fits openings that no longer fit and reports them', () => {
    const doc = fixtureDoc.lRoom();
    // An opening that almost fills the clear span; the 2 cm thickness floor makes the end walls relatively thicker.
    doc.openings.big = {
      ...(fixtureDoc.apartment().openings['door-hall'] as NonNullable<ProjectDoc['openings'][string]>),
      id: 'big',
      wallId: 'w1',
      offsetCm: 200,
      widthCm: 385,
    };
    const report = rescaleDocument(doc, 0.1);
    expect(report.shrunkOpeningIds.concat(report.deletedOpeningIds)).toContain('big');
    assertDocInvariants(doc);
  });

  it('refuses a scale that would leave the world and changes nothing', () => {
    const walls = furnishedApartment();
    const before = structuredClone(walls);
    expect(code(() => rescaleDocument(walls, (WORLD_EXTENT_CM / 900) * 1.001))).toBe('OUT_OF_WORLD');
    expect(walls).toEqual(before);

    const items = furnishedApartment();
    const far = Object.values(items.placements)[0] as Placement;
    far.xCm = 60_000;
    const snapshot = structuredClone(items);
    expect(code(() => rescaleDocument(items, 2))).toBe('OUT_OF_WORLD');
    expect(items).toEqual(snapshot);
    expect(code(() => rescaleDocument(items, 1.5))).toBeUndefined();
  });

  it('rejects factors that are not positive and finite', () => {
    for (const k of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const doc = fixtureDoc.lRoom();
      const before = structuredClone(doc);
      expect(code(() => rescaleDocument(doc, k))).toBe('INVALID_ARGUMENT');
      expect(doc).toEqual(before);
    }
  });

  it('k = 1 changes nothing', () => {
    const doc = furnishedApartment();
    const before = structuredClone(doc);
    expect(rescaleDocument(doc, 1).droppedWallIds).toEqual([]);
    expect(doc).toEqual(before);
  });

  it('joined wall ends stay exactly equal after a shrink that merges nearby nodes', () => {
    const doc = fixtureDoc.lRoom();
    rescaleDocument(doc, 0.002); // 400 cm walls become 0.8 cm: dropped; the corners merge
    assertDocInvariants(doc);
    const closed = fixtureDoc.lRoom();
    rescaleDocument(closed, 0.3);
    for (const w of Object.values(closed.walls)) expect(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)).toBeGreaterThan(1);
    expect(wallOf(closed, 'w1').b).toEqual(wallOf(closed, 'w2').a);
  });
});

/** Max absolute difference between two documents' numbers (same shape assumed). */
function maxDiff(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    let max = 0;
    for (const key of Object.keys(a)) {
      max = Math.max(max, maxDiff((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
    }
    return max;
  }
  return a === b ? 0 : Number.POSITIVE_INFINITY;
}

describe('rescale properties (A§9.2)', () => {
  it('rescale(k) then rescale(1/k) is the identity when nothing is clamped or deleted', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 2, noNaN: true }), (k) => {
        const doc = furnishedApartment();
        const original = structuredClone(doc);
        const first = rescaleDocument(doc, k);
        expect(first.clampedWallIds).toEqual([]);
        expect(first.droppedWallIds).toEqual([]);
        const second = rescaleDocument(doc, 1 / k);
        expect(second.clampedWallIds).toEqual([]);
        expect(maxDiff(doc, original)).toBeLessThan(1e-6);
      }),
      { numRuns: FC_RUNS },
    );
  });

  it('heights, sills, elevations and W x D x H never change, for any k', () => {
    fc.assert(
      fc.property(fc.double({ min: -3, max: 3, noNaN: true }), (e) => {
        const doc = furnishedApartment();
        const before = structuredClone(doc);
        try {
          rescaleDocument(doc, 10 ** e);
        } catch (err) {
          expect(err).toBeInstanceOf(DomainError);
          expect(doc).toEqual(before);
          return;
        }
        for (const w of Object.values(doc.walls)) expect(w.heightCm).toBe(wallOf(before, w.id).heightCm);
        for (const o of Object.values(doc.openings)) {
          const was = before.openings[o.id];
          expect([o.heightCm, o.sillCm]).toEqual([was?.heightCm, was?.sillCm]);
        }
        for (const p of Object.values(doc.placements)) {
          const was = before.placements[p.id] as Placement;
          expect([p.widthCm, p.depthCm, p.heightCm, p.elevationCm]).toEqual([
            was.widthCm,
            was.depthCm,
            was.heightCm,
            was.elevationCm,
          ]);
        }
      }),
      { numRuns: FC_RUNS },
    );
  });

  it('every layout is scaled', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.25, max: 4, noNaN: true }), (k) => {
        const doc = furnishedApartment();
        const before = structuredClone(doc);
        rescaleDocument(doc, k);
        for (const layout of Object.keys(doc.layouts)) {
          for (const p of Object.values(doc.placements).filter((q) => q.layoutId === layout)) {
            const was = before.placements[p.id] as Placement;
            expect(p.xCm).toBeCloseTo(was.xCm * k, 6);
            expect(p.yCm).toBeCloseTo(was.yCm * k, 6);
          }
        }
      }),
      { numRuns: Math.max(20, Math.floor(FC_RUNS / 2)) },
    );
  });

  it('extreme k (1e-3 ... 1e3) gives a valid document or OUT_OF_WORLD, never anything else', () => {
    const starts: [string, () => ProjectDoc][] = [
      ['apartment', furnishedApartment],
      ['lRoom', fixtureDoc.lRoom],
      ['suggested', fixtureDoc.withSuggestedOpenings],
    ];
    for (const [, make] of starts) {
      fc.assert(
        fc.property(fc.double({ min: -3, max: 3, noNaN: true }), (e) => {
          const doc = make();
          const before = structuredClone(doc);
          try {
            rescaleDocument(doc, 10 ** e);
          } catch (err) {
            expect(err).toBeInstanceOf(DomainError);
            expect((err as DomainError).code).toBe('OUT_OF_WORLD');
            expect(doc).toEqual(before);
            return;
          }
          assertDocInvariants(doc);
        }),
        { numRuns: FC_RUNS },
      );
    }
  });
});

describe('one mixed sequence of every domain op, rescale included (A§9.2)', () => {
  const starts: [string, () => ProjectDoc][] = [
    ['empty', fixtureDoc.empty],
    ['apartment, calibrated, two layouts', furnishedApartment],
    ['L room', () => ({ ...fixtureDoc.lRoom(), calibration: cal(600, 500) })],
  ];
  for (const [name, make] of starts) {
    it(
      `keeps the document valid after every step; a rejected step changes nothing (${name})`,
      () => {
        const start = make();
        fc.assert(
          fc.property(mixedOpSequence(start), (steps) => {
            const doc = structuredClone(start);
            for (const step of steps) {
              const before = structuredClone(doc);
              try {
                step.apply(doc);
              } catch (e) {
                expect(e).toBeInstanceOf(DomainError);
                expect(doc).toEqual(before);
              }
              assertDocInvariants(doc);
            }
          }),
          { numRuns: FC_RUNS },
        );
      },
      PROP_TIMEOUT_MS * 4,
    );
  }

  it('is not vacuous: structure, item, layout and rescale steps all apply, and a visible share is rejected', () => {
    const applied = new Map<string, number>();
    let rejected = 0;
    let total = 0;
    fc.assert(
      fc.property(mixedOpSequence(fixtureDoc.empty()), (steps) => {
        const doc = furnishedApartment();
        for (const step of steps) {
          total++;
          try {
            step.apply(doc);
            applied.set(step.label, (applied.get(step.label) ?? 0) + 1);
          } catch {
            rejected++;
          }
        }
      }),
      { numRuns: 100 },
    );
    expect(rejected / total).toBeGreaterThan(0.02);
    expect(rejected / total).toBeLessThan(0.7);
    for (const label of [
      'addWalls',
      'moveEndpoints',
      'placeOpening',
      'add',
      'move',
      'createLayout',
      'rescaleDocument',
      'setCalibration',
    ]) {
      expect(applied.get(label) ?? 0, label).toBeGreaterThan(0);
    }
  });
});
