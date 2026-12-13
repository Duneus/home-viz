import { acceptDetection, createDefaultDoc } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import { countProposal, lowConfidenceWalls, proposalGeometry, refilterAgainst } from '../../src/detection/proposal';
import { lengthWeightedMedian, toAcceptInput, wholeDegrees } from '../../src/detection/toAcceptInput';
import { openingOf, roomResult, wallOf } from './support';

let n = 0;
const ids = () => ({ runId: 'run-9', newId: () => `id-${++n}` });

describe('toAcceptInput', () => {
  it('stores the drawing angle in whole degrees, an almost axis-aligned plan as 0', () => {
    expect(wholeDegrees(89.9)).toBe(0);
    expect(wholeDegrees(0.2)).toBe(0);
    expect(wholeDegrees(12.4)).toBe(12);
    expect(wholeDegrees(44.6)).toBe(45);
  });

  it('uses the length-weighted median thickness, not a plain mode or mean', () => {
    expect(
      lengthWeightedMedian([
        { value: 26, weight: 100 },
        { value: 12, weight: 600 },
        { value: 8, weight: 300 },
      ]),
    ).toBe(12);
    expect(lengthWeightedMedian([])).toBeNull();
    const result = roomResult({
      walls: [
        wallOf('a', [0, 0], [1000, 0], { thicknessCm: 24 }),
        wallOf('b', [0, 100], [300, 100], { thicknessCm: 10 }),
        wallOf('c', [0, 200], [300, 200], { thicknessCm: 10 }),
      ],
      openings: [],
    });
    expect(toAcceptInput(result, ids()).medianThicknessCm).toBe(24); // 1000 of 1600 cm is 24 cm thick
  });

  it('allocates ids, remaps opening wall ids, drops openings of unknown walls and carries the defaults of the type', () => {
    const result = roomResult({
      openings: [
        openingOf('o0', 'w0', 200, 90),
        openingOf('o1', 'w2', 100, 120, 'window'),
        openingOf('ox', 'nope', 1, 90),
      ],
    });
    const input = toAcceptInput(result, ids());
    expect(input.runId).toBe('run-9');
    expect(new Set(input.walls.map((w) => w.id)).size).toBe(4);
    expect(input.openings).toHaveLength(2);
    const byId = new Map(input.walls.map((w, i) => [result.walls[i]?.tempId, w.id]));
    expect(input.openings[0]).toMatchObject({
      wallId: byId.get('w0'),
      status: 'suggested',
      type: 'door',
      heightCm: 205,
      sillCm: 0,
      offsetCm: 200,
    });
    expect(input.openings[1]).toMatchObject({ wallId: byId.get('w2'), type: 'window', heightCm: 120, sillCm: 90 });
    expect(input.dominantAngleDeg).toBe(3);
  });

  it('feeds acceptDetection: walls are auto with confidence, openings are suggested, first accept sets the defaults', () => {
    const doc = createDefaultDoc({ layoutId: 'l', createdAt: '2026-01-01T00:00:00.000Z' });
    doc.calibration = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 };
    const report = acceptDetection(doc, toAcceptInput(roomResult(), ids()));
    expect(report.skippedOpeningIds).toEqual([]);
    const walls = Object.values(doc.walls);
    expect(walls).toHaveLength(4);
    expect(walls.every((w) => w.source === 'auto' && w.detectionRunId === 'run-9')).toBe(true);
    expect(walls.map((w) => w.confidence).sort()).toEqual([0.3, 0.9, 0.9, 0.9]);
    expect(Object.values(doc.openings).map((o) => o.status)).toEqual(['suggested']);
    expect(doc.settings.firstDetectionAccepted).toBe(true);
    expect(doc.settings.defaultWallThicknessCm).toBe(12);
  });
});

describe('proposal helpers', () => {
  it('counts walls, openings, low-confidence walls and loose ends', () => {
    expect(countProposal(roomResult())).toEqual({ walls: 4, openings: 1, lowConfidence: 1, danglingEnds: 1 });
  });

  it('builds the geometry through the shared function: a solid per wall and a cut per suggested opening', () => {
    const geo = proposalGeometry(roomResult(), 260);
    expect(Object.keys(geo.solids).sort()).toEqual(['w0', 'w1', 'w2', 'w3']);
    expect(geo.solids.w0?.cuts.map((c) => c.openingId)).toEqual(['o0']);
    expect(geo.solids.w0?.cuts[0]?.status).toBe('suggested');
  });

  it('tolerates degenerate proposal walls (no solid) without throwing', () => {
    const result = roomResult({ walls: [wallOf('t', [0, 0], [0.3, 0])], openings: [] });
    expect(() => proposalGeometry(result, 260)).not.toThrow();
  });

  it('re-filtering drops walls that now exist and keeps the rest (R-20)', () => {
    const doc = createDefaultDoc({ layoutId: 'l', createdAt: '2026-01-01T00:00:00.000Z' });
    doc.walls.mine = {
      id: 'mine',
      a: { x: 0, y: 0 },
      b: { x: 400, y: 0 },
      thicknessCm: 12,
      heightCm: 260,
      source: 'manual',
      confidence: null,
      detectionRunId: null,
    };
    const filtered = refilterAgainst(roomResult(), doc);
    expect(filtered.walls.map((w) => w.tempId)).not.toContain('w0');
    expect(filtered.walls.length).toBe(3);
  });

  it('lists the low-confidence walls of the document, least certain first, auto walls only', () => {
    const doc = createDefaultDoc({ layoutId: 'l', createdAt: '2026-01-01T00:00:00.000Z' });
    const w = (id: string, source: 'auto' | 'manual', confidence: number | null) => ({
      id,
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      thicknessCm: 12,
      heightCm: 260,
      source,
      confidence,
      detectionRunId: null,
    });
    doc.walls.a = w('a', 'auto', 0.4);
    doc.walls.b = w('b', 'auto', 0.2);
    doc.walls.c = w('c', 'auto', 0.9);
    doc.walls.d = w('d', 'manual', null);
    expect(lowConfidenceWalls(doc).map((x) => x.id)).toEqual(['b', 'a']);
  });
});
