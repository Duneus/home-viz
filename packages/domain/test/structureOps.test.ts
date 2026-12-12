import * as fc from 'fast-check';
import { enablePatches, produceWithPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  acceptDetection,
  addWalls,
  applyHeightToAllWalls,
  buildTopology,
  computeWallGeometry,
  DomainError,
  deleteStructure,
  type EndRef,
  type Id,
  moveEndpoints,
  moveWalls,
  type Opening,
  type ProjectDoc,
  placeOpening,
  refitOpenings,
  setWallLength,
  setWallProps,
  snapDrawPoint,
  splitWall,
  updateOpening,
  updateSettings,
  type Wall,
} from '../src';
import { assertDocInvariants, fixtureDoc, structureOpSequence } from '../src/testing';
import { FC_RUNS, PROP_TIMEOUT_MS } from './support';

enablePatches();

const wallOf = (doc: ProjectDoc, id: Id): Wall => doc.walls[id] as Wall;
const openingOf = (doc: ProjectDoc, id: Id): Opening => doc.openings[id] as Opening;
const pt = (doc: ProjectDoc, id: Id, end: 'a' | 'b') => ({ ...wallOf(doc, id)[end] });

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return undefined;
}

/** The op throws this DomainError code and leaves the document exactly as it was. */
function rejects(doc: ProjectDoc, fn: () => unknown): string | undefined {
  const before = structuredClone(doc);
  const c = code(fn);
  expect(doc).toEqual(before);
  return c;
}

const opening = (id: Id, wallId: Id, offsetCm: number, widthCm = 80, extra: Partial<Opening> = {}): Opening => ({
  id,
  wallId,
  type: 'door',
  status: 'confirmed',
  offsetCm,
  widthCm,
  heightCm: 205,
  sillCm: 0,
  hinge: 'start',
  swing: 'left',
  guessedType: null,
  ...extra,
});

describe('addWalls', () => {
  it('drops walls shorter than 1 cm (incl. a zero-length chain click) into droppedWallIds', () => {
    const doc = fixtureDoc.empty();
    const report = addWalls(doc, [
      { id: 'ok', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
      { id: 'zero', a: { x: 100, y: 0 }, b: { x: 100, y: 0 } },
      { id: 'tiny', a: { x: 100, y: 0 }, b: { x: 100.9, y: 0 } },
    ]);
    expect(report.droppedWallIds).toEqual(['zero', 'tiny']);
    expect(Object.keys(doc.walls)).toEqual(['ok']);
    assertDocInvariants(doc);
  });

  it('uses the project defaults and the options; records provenance', () => {
    const doc = fixtureDoc.empty();
    doc.settings.defaultWallThicknessCm = 15;
    doc.settings.defaultWallHeightCm = 270;
    addWalls(doc, [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }]);
    expect(wallOf(doc, 'w')).toMatchObject({ thicknessCm: 15, heightCm: 270, source: 'manual', confidence: null });
    addWalls(doc, [{ id: 'x', a: { x: 0, y: 50 }, b: { x: 100, y: 50 } }], {
      source: 'auto',
      thicknessCm: 20,
      heightCm: 250,
      detectionRunId: 'run',
      confidence: { x: 0.7 },
    });
    expect(wallOf(doc, 'x')).toMatchObject({
      thicknessCm: 20,
      heightCm: 250,
      source: 'auto',
      confidence: 0.7,
      detectionRunId: 'run',
    });
  });

  it('writes endpoints within 0.5 cm of existing endpoints with exactly equal coordinates, not 0.6 cm', () => {
    const doc = fixtureDoc.lRoom();
    addWalls(doc, [
      { id: 'near', a: { x: 400.3, y: 0.2 }, b: { x: 600, y: -100 } },
      { id: 'far', a: { x: 0.6, y: 290 }, b: { x: -200, y: 400 } },
    ]);
    expect(pt(doc, 'near', 'a')).toEqual({ x: 400, y: 0 });
    expect(pt(doc, 'far', 'a')).toEqual({ x: 0.6, y: 290 });
    const topo = buildTopology(doc.walls);
    expect(topo.ends.near?.a.kind).toBe('node');
    expect(topo.ends.far?.a.kind).toBe('free');
  });

  it('joins new endpoints to each other and projects an endpoint near a centre-line onto it (tee)', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [
      { id: 'host', a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
      { id: 'stem', a: { x: 200, y: 0.4 }, b: { x: 200, y: 300 } },
      { id: 'c1', a: { x: 0, y: 100 }, b: { x: 100, y: 100 } },
      { id: 'c2', a: { x: 100.3, y: 99.8 }, b: { x: 100, y: 200 } },
    ]);
    expect(pt(doc, 'stem', 'a')).toEqual({ x: 200, y: 0 });
    expect(buildTopology(doc.walls).ends.stem?.a).toMatchObject({ kind: 'tee', hostWallId: 'host' });
    expect(pt(doc, 'c2', 'a')).toEqual(pt(doc, 'c1', 'b'));
  });

  it('never moves existing walls', () => {
    const doc = fixtureDoc.apartment();
    const before = structuredClone(doc.walls);
    addWalls(doc, [{ id: 'new', a: { x: 300.2, y: 250.3 }, b: { x: 450, y: 300 } }]);
    for (const [id, wall] of Object.entries(before)) expect(doc.walls[id]).toEqual(wall);
  });

  it('is atomic: duplicate ids, non-finite and out-of-world input change nothing', () => {
    const doc = fixtureDoc.lRoom();
    const w = (id: Id, x: number) => ({ id, a: { x: 0, y: 0 }, b: { x, y: 50 } });
    expect(rejects(doc, () => addWalls(doc, [w('ok', 100), w('w1', 100)]))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => addWalls(doc, [w('p', 100), w('p', 200)]))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => addWalls(doc, [w('ok', 100), w('nan', Number.NaN)]))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => addWalls(doc, [w('ok', 100), w('far', 100_001)]))).toBe('OUT_OF_WORLD');
    expect(rejects(doc, () => addWalls(doc, [w('ok', 100)], { thicknessCm: 1 }))).toBe('INVALID_ARGUMENT');
  });

  it('re-fits the openings of an existing wall that now meets a thicker wall (R-25)', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 200, y: 0 } }]);
    placeOpening(doc, opening('d', 'w', 50, 90)); // 5..95
    const report = addWalls(doc, [{ id: 'fat', a: { x: 0, y: 0 }, b: { x: 0, y: 200 } }], { thicknessCm: 40 });
    expect(report.shrunkOpeningIds).toEqual(['d']);
    expect(openingOf(doc, 'd').offsetCm - openingOf(doc, 'd').widthCm / 2).toBeCloseTo(20, 9); // clear start = 40 / 2
  });
});

describe('placeOpening / updateOpening', () => {
  it('places an opening centred; NO_ROOM when nothing >= 30 cm is left', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }]);
    placeOpening(doc, opening('d1', 'w', 50, 90));
    expect(openingOf(doc, 'd1')).toMatchObject({ offsetCm: 50, widthCm: 90 });
    expect(rejects(doc, () => placeOpening(doc, opening('d2', 'w', 50, 80)))).toBe('NO_ROOM');
    expect(rejects(doc, () => placeOpening(doc, opening('d3', 'w', 500, 80)))).toBe('NO_ROOM');
  });

  it('a door clicked 10 cm from a corner keeps its 80 cm and slides into the clear span', () => {
    const doc = fixtureDoc.lRoom(); // w1 is 400 long, clear span [6, 394]
    placeOpening(doc, opening('near-start', 'w1', 10));
    expect(openingOf(doc, 'near-start')).toMatchObject({ offsetCm: 46, widthCm: 80 });
    placeOpening(doc, opening('near-end', 'w1', 395));
    expect(openingOf(doc, 'near-end')).toMatchObject({ offsetCm: 354, widthCm: 80 });
    expect(refitOpenings(structuredClone(doc))).toEqual({ shrunkOpeningIds: [], deletedOpeningIds: [] });
    assertDocInvariants(doc);
  });

  it('slides away from neighbours (>= 5 cm gap) into the nearest free span, keeping the width', () => {
    const doc = fixtureDoc.lRoom();
    placeOpening(doc, opening('d1', 'w1', 100, 80)); // [60, 140]
    placeOpening(doc, opening('d2', 'w1', 150, 80)); // wants [110, 190]: slides to [145, 225]
    expect(openingOf(doc, 'd2')).toMatchObject({ offsetCm: 185, widthCm: 80 });
    placeOpening(doc, opening('d3', 'w1', 50, 40)); // free before d1 is [6, 55]: slides to [15, 55]
    expect(openingOf(doc, 'd3')).toMatchObject({ offsetCm: 35, widthCm: 40 });
    expect(refitOpenings(structuredClone(doc))).toEqual({ shrunkOpeningIds: [], deletedOpeningIds: [] });
  });

  it('shrinks only when the free span is narrower than the opening', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [{ id: 'short', a: { x: 0, y: 0 }, b: { x: 60, y: 0 } }]); // clear span [0, 60]
    placeOpening(doc, opening('d', 'short', 10, 80));
    expect(openingOf(doc, 'd')).toMatchObject({ offsetCm: 30, widthCm: 60 });
    const room = fixtureDoc.lRoom();
    placeOpening(room, opening('a', 'w1', 100, 80)); // [60, 140]
    placeOpening(room, opening('b', 'w1', 250, 100)); // [200, 300]
    placeOpening(room, opening('c', 'w1', 170, 80)); // free [145, 195] = 50 wide
    expect(openingOf(room, 'c')).toMatchObject({ offsetCm: 170, widthCm: 50 });
    assertDocInvariants(room);
  });

  it('rejects an opening when no free span reaches 30 cm, and an occupied wall', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [
      { id: 'tiny', a: { x: 0, y: 0 }, b: { x: 25, y: 0 } },
      { id: 'w', a: { x: 0, y: 100 }, b: { x: 200, y: 100 } },
    ]);
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'tiny', 12)))).toBe('NO_ROOM');
    placeOpening(doc, opening('a', 'w', 50, 80)); // [10, 90]
    placeOpening(doc, opening('b', 'w', 160, 100)); // [110, 210] -> slid to the span end: [95+5.., 200]
    expect(rejects(doc, () => placeOpening(doc, opening('c', 'w', 100, 60)))).toBe('NO_ROOM');
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'w', 500, 80)))).toBe('NO_ROOM');
  });

  it('rejects invalid openings and unknown walls without changing anything', () => {
    const doc = fixtureDoc.lRoom();
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'nope', 50)))).toBe('NOT_FOUND');
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'w1', Number.NaN)))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'w1', 50, 0)))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'w1', 50, 80, { heightCm: 0 })))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'w1', 50, 80, { sillCm: 501 })))).toBe('INVALID_ARGUMENT');
    placeOpening(doc, opening('d', 'w1', 200));
    expect(rejects(doc, () => placeOpening(doc, opening('d', 'w1', 300)))).toBe('INVALID_ARGUMENT');
  });

  it('confirms a suggestion with the given type; dismissing is deleteStructure', () => {
    const doc = fixtureDoc.withSuggestedOpenings();
    updateOpening(doc, 's-door', { status: 'confirmed', type: 'window', heightCm: 120, sillCm: 90 });
    expect(openingOf(doc, 's-door')).toMatchObject({ status: 'confirmed', type: 'window', sillCm: 90 });
    const geo = computeWallGeometry(doc.walls, doc.openings);
    expect(geo.solids.w1?.pieces.length).toBe(2);
    deleteStructure(doc, { wallIds: [], openingIds: ['s-window'] });
    expect(doc.openings['s-window']).toBeUndefined();
    assertDocInvariants(doc);
  });

  it('fits an offset/width change; NO_ROOM and invalid patches change nothing', () => {
    const doc = fixtureDoc.lRoom();
    placeOpening(doc, opening('a', 'w1', 100, 80));
    placeOpening(doc, opening('b', 'w1', 250, 80));
    updateOpening(doc, 'b', { offsetCm: 150 }); // would overlap a [60,140]: shrinks to the free part
    expect(openingOf(doc, 'b').offsetCm - openingOf(doc, 'b').widthCm / 2).toBeGreaterThanOrEqual(145 - 1e-9);
    expect(rejects(doc, () => updateOpening(doc, 'b', { offsetCm: 100 }))).toBe('NO_ROOM');
    expect(rejects(doc, () => updateOpening(doc, 'b', { widthCm: -3 }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateOpening(doc, 'b', { type: 'gate' as never }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateOpening(doc, 'zzz', { hinge: 'end' }))).toBe('NOT_FOUND');
    updateOpening(doc, 'a', { hinge: 'end', swing: 'right' });
    expect(openingOf(doc, 'a')).toMatchObject({ hinge: 'end', swing: 'right', offsetCm: 100, widthCm: 80 });
  });
});

describe('moveEndpoints (§2.1d)', () => {
  it('stretches the neighbours joined at the moved corner and keeps them exactly equal', () => {
    const doc = fixtureDoc.lRoom();
    const report = moveEndpoints(doc, [{ wallId: 'w1', end: 'b' }], { x: 50, y: 20 }, { detach: false });
    expect(pt(doc, 'w1', 'b')).toEqual({ x: 450, y: 20 });
    expect(pt(doc, 'w2', 'a')).toEqual({ x: 450, y: 20 });
    expect(pt(doc, 'w1', 'a')).toEqual({ x: 0, y: 0 });
    expect(report.detachedEnds).toEqual([]);
    assertDocInvariants(doc);
  });

  it('Alt (detach) moves only the given endpoint and leaves the join', () => {
    const doc = fixtureDoc.lRoom();
    moveEndpoints(doc, [{ wallId: 'w1', end: 'b' }], { x: 50, y: 0 }, { detach: true });
    expect(pt(doc, 'w1', 'b')).toEqual({ x: 450, y: 0 });
    expect(pt(doc, 'w2', 'a')).toEqual({ x: 400, y: 0 });
    expect(buildTopology(doc.walls).ends.w1?.b.kind).toBe('free');
  });

  it('re-projects tees on a moved host along their own direction; a miss detaches and the end stays', () => {
    const doc = fixtureDoc.tJunction(); // host (0,0)-(400,0), stem (200,0)-(200,300)
    moveEndpoints(doc, [{ wallId: 'host', end: 'b' }], { x: 0, y: 100 }, { detach: false });
    expect(pt(doc, 'stem', 'a')).toEqual({ x: 200, y: 50 });
    expect(pt(doc, 'stem', 'b')).toEqual({ x: 200, y: 300 });
    expect(buildTopology(doc.walls).ends.stem?.a.kind).toBe('tee');

    const miss = fixtureDoc.tJunction();
    const report = moveEndpoints(miss, [{ wallId: 'host', end: 'b' }], { x: -300, y: 0 }, { detach: false });
    expect(report.detachedEnds).toEqual([{ wallId: 'stem', end: 'a' }]);
    expect(pt(miss, 'stem', 'a')).toEqual({ x: 200, y: 0 });
    expect(buildTopology(miss.walls).ends.stem?.a.kind).toBe('free');
  });

  it('refits openings that no longer fit and reports them (R-25)', () => {
    const doc = fixtureDoc.lRoom();
    placeOpening(doc, opening('d', 'w1', 200, 100)); // [150, 250]
    const report = moveEndpoints(doc, [{ wallId: 'w1', end: 'b' }], { x: -170, y: 0 }, { detach: false }); // wall 230 long
    expect(report.shrunkOpeningIds).toEqual(['d']);
    const o = openingOf(doc, 'd');
    expect(o.offsetCm + o.widthCm / 2).toBeLessThanOrEqual(230 - 6 + 1e-9);
    const gone = moveEndpoints(doc, [{ wallId: 'w1', end: 'b' }], { x: -100, y: 0 }, { detach: false }); // wall 130 long
    expect(gone.deletedOpeningIds).toEqual(['d']);
    expect(doc.openings.d).toBeUndefined();
    assertDocInvariants(doc);
  });

  it('throws DEGENERATE_WALL / OUT_OF_WORLD / NOT_FOUND / INVALID_ARGUMENT and changes nothing', () => {
    const doc = fixtureDoc.lRoom();
    const w1b: EndRef = { wallId: 'w1', end: 'b' };
    expect(rejects(doc, () => moveEndpoints(doc, [w1b], { x: -400, y: 0 }, { detach: true }))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => moveEndpoints(doc, [w1b], { x: -399.5, y: 0 }, { detach: true }))).toBe(
      'DEGENERATE_WALL',
    );
    expect(rejects(doc, () => moveEndpoints(doc, [w1b], { x: 1e6, y: 0 }, { detach: false }))).toBe('OUT_OF_WORLD');
    expect(rejects(doc, () => moveEndpoints(doc, [{ wallId: 'x', end: 'a' }], { x: 1, y: 0 }, { detach: false }))).toBe(
      'NOT_FOUND',
    );
    expect(rejects(doc, () => moveEndpoints(doc, [w1b], { x: Number.NaN, y: 0 }, { detach: false }))).toBe(
      'INVALID_ARGUMENT',
    );
    expect(moveEndpoints(doc, [w1b], { x: 0, y: 0 }, { detach: false }).detachedEnds).toEqual([]);
  });

  it('welds an endpoint dropped within 0.5 cm of another to exactly equal coordinates', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [
      { id: 'p', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
      { id: 'q', a: { x: 300, y: 0 }, b: { x: 300, y: 100 } },
    ]);
    moveEndpoints(doc, [{ wallId: 'q', end: 'a' }], { x: -199.7, y: 0.2 }, { detach: false });
    expect(pt(doc, 'q', 'a')).toEqual({ x: 100, y: 0 });
  });
});

describe('moveWalls', () => {
  it('moves a body rigidly and stretches the walls joined at its corners', () => {
    const doc = fixtureDoc.lRoom();
    moveWalls(doc, ['w1'], { x: 0, y: 30 });
    expect(wallOf(doc, 'w1')).toMatchObject({ a: { x: 0, y: 30 }, b: { x: 400, y: 30 } });
    expect(pt(doc, 'w2', 'a')).toEqual({ x: 400, y: 30 });
    expect(pt(doc, 'w4', 'b')).toEqual({ x: 0, y: 30 });
    expect(pt(doc, 'w3', 'a')).toEqual({ x: 400, y: 300 });
    assertDocInvariants(doc);
  });

  it('re-projects the moved wall`s own T-attached end onto its unmoved host along its direction', () => {
    const doc = fixtureDoc.tJunction();
    moveWalls(doc, ['stem'], { x: 50, y: 40 });
    expect(wallOf(doc, 'stem')).toMatchObject({ a: { x: 250, y: 0 }, b: { x: 250, y: 340 } });
    expect(buildTopology(doc.walls).ends.stem?.a.kind).toBe('tee');
  });

  it('detaches the own tee end when the projection misses the host (reported, rigid position)', () => {
    const doc = fixtureDoc.tJunction();
    const report = moveWalls(doc, ['stem'], { x: 500, y: 0 });
    expect(report.detachedEnds).toEqual([{ wallId: 'stem', end: 'a' }]);
    expect(wallOf(doc, 'stem')).toMatchObject({ a: { x: 700, y: 0 }, b: { x: 700, y: 300 } });
  });

  it('moves a host and its attached stem together without re-projection', () => {
    const doc = fixtureDoc.tJunction();
    moveWalls(doc, ['host', 'stem'], { x: 30, y: 30 });
    expect(wallOf(doc, 'stem')).toMatchObject({ a: { x: 230, y: 30 }, b: { x: 230, y: 330 } });
    expect(buildTopology(doc.walls).ends.stem?.a.kind).toBe('tee');
  });

  it('throws DEGENERATE_WALL when a neighbour would collapse, and changes nothing', () => {
    const doc = fixtureDoc.lRoom();
    addWalls(doc, [{ id: 'short', a: { x: 400, y: 0 }, b: { x: 400, y: -50 } }]);
    expect(rejects(doc, () => moveWalls(doc, ['w2'], { x: 0, y: -50 }))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => moveWalls(doc, ['nope'], { x: 1, y: 1 }))).toBe('NOT_FOUND');
    expect(rejects(doc, () => moveWalls(doc, ['w1'], { x: 0, y: 1e7 }))).toBe('OUT_OF_WORLD');
  });
});

describe('setWallLength / setWallProps / applyHeightToAllWalls / splitWall / deleteStructure', () => {
  it('keeps a fixed, moves b along the wall and drags the joined neighbours', () => {
    const doc = fixtureDoc.lRoom();
    setWallLength(doc, 'w1', 500);
    expect(wallOf(doc, 'w1')).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 500, y: 0 } });
    expect(pt(doc, 'w2', 'a')).toEqual({ x: 500, y: 0 });
    setWallLength(doc, 'w1', 250);
    expect(pt(doc, 'w1', 'b').x).toBeCloseTo(250, 9);
    assertDocInvariants(doc);
  });

  it('typed length 0 or below 1 cm is DEGENERATE_WALL; NaN is INVALID_ARGUMENT', () => {
    const doc = fixtureDoc.lRoom();
    expect(rejects(doc, () => setWallLength(doc, 'w1', 0))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => setWallLength(doc, 'w1', 0.99))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => setWallLength(doc, 'w1', -5))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => setWallLength(doc, 'w1', Number.NaN))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => setWallLength(doc, 'w1', 1e9))).toBe('OUT_OF_WORLD');
    expect(rejects(doc, () => setWallLength(doc, 'zz', 10))).toBe('NOT_FOUND');
  });

  it('shortening a host breaks the tees that no longer lie on it', () => {
    const doc = fixtureDoc.tJunction();
    const report = setWallLength(doc, 'host', 150);
    expect(report.detachedEnds).toEqual([{ wallId: 'stem', end: 'a' }]);
  });

  it('setWallProps validates ranges and re-fits openings when the thickness grows (R-25)', () => {
    const doc = fixtureDoc.lRoom();
    placeOpening(doc, opening('d', 'w1', 60, 100)); // [10, 110] (clear start 6)
    expect(rejects(doc, () => setWallProps(doc, 'w1', { thicknessCm: 1 }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => setWallProps(doc, 'w1', { heightCm: 501 }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => setWallProps(doc, 'w1', { heightCm: Number.NaN }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => setWallProps(doc, 'nope', { heightCm: 100 }))).toBe('NOT_FOUND');
    setWallProps(doc, 'w1', { heightCm: 300 });
    expect(wallOf(doc, 'w1').heightCm).toBe(300);
    const report = setWallProps(doc, 'w4', { thicknessCm: 40 }); // clear start of w1 -> 20
    expect(report.shrunkOpeningIds).toEqual(['d']);
    expect(openingOf(doc, 'd').offsetCm - openingOf(doc, 'd').widthCm / 2).toBeCloseTo(20, 9);
    assertDocInvariants(doc);
    const late = fixtureDoc.lRoom();
    placeOpening(late, opening('x', 'w1', 364, 60)); // [334, 394]
    const gone = setWallProps(late, 'w2', { thicknessCm: 100 }); // clear end of w1 -> 350: 16 cm left
    expect(gone.deletedOpeningIds).toEqual(['x']);
    expect(late.openings.x).toBeUndefined();
    assertDocInvariants(late);
  });

  it('applyHeightToAllWalls sets every wall and validates the range', () => {
    const doc = fixtureDoc.apartment();
    applyHeightToAllWalls(doc, 300);
    expect(Object.values(doc.walls).every((w) => w.heightCm === 300)).toBe(true);
    expect(rejects(doc, () => applyHeightToAllWalls(doc, 49))).toBe('INVALID_ARGUMENT');
    expect(doc.settings.defaultWallHeightCm).toBe(260);
  });

  it('splitWall makes two joined collinear walls and moves the openings by their centre', () => {
    const doc = fixtureDoc.apartment();
    splitWall(doc, 'h1', 100, 'h1b');
    expect(wallOf(doc, 'h1').b).toEqual({ x: 100, y: 250 });
    expect(wallOf(doc, 'h1b')).toMatchObject({ a: { x: 100, y: 250 }, b: { x: 300, y: 250 }, thicknessCm: 10 });
    expect(openingOf(doc, 'door-hall')).toMatchObject({ wallId: 'h1b', offsetCm: 50, widthCm: 90 });
    expect(buildTopology(doc.walls).ends.h1?.b.kind).toBe('node');
    assertDocInvariants(doc);
  });

  it('splitWall re-fits an opening that straddles the cut', () => {
    const doc = fixtureDoc.apartment();
    const report = splitWall(doc, 'h1', 150, 'h1b');
    expect(report.shrunkOpeningIds).toEqual(['door-hall']);
    const o = openingOf(doc, 'door-hall');
    expect(o.wallId).toBe('h1b');
    expect(o.offsetCm - o.widthCm / 2).toBeCloseTo(5, 9);
    assertDocInvariants(doc);
  });

  it('splitWall welds the new point to a wall end it lands within 0.5 cm of', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [
      { id: 'h', a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
      { id: 'v', a: { x: 200, y: 0 }, b: { x: 200, y: 100 } },
    ]);
    splitWall(doc, 'h', 200.4, 'h2');
    expect(pt(doc, 'h', 'b')).toEqual({ x: 200, y: 0 });
    expect(pt(doc, 'h2', 'a')).toEqual({ x: 200, y: 0 });
    expect(buildTopology(doc.walls).ends.h2?.a.kind).toBe('node');
  });

  it('deleting a node member re-fits the walls that were joined to it (node -> tee widens the clearance)', () => {
    const doc = fixtureDoc.empty();
    addWalls(doc, [{ id: 'host', a: { x: 0, y: 0 }, b: { x: 400, y: 0 } }], { thicknessCm: 40 });
    addWalls(
      doc,
      [
        { id: 'a', a: { x: 200, y: 0 }, b: { x: 200, y: 200 } },
        { id: 'b', a: { x: 200, y: 0 }, b: { x: 200, y: -200 } },
      ],
      { thicknessCm: 10 },
    );
    placeOpening(doc, opening('d', 'a', 20, 30)); // a and b form a node: clear start 5 -> [5, 35]
    expect(openingOf(doc, 'd').widthCm).toBe(30);
    deleteStructure(doc, { wallIds: ['b'], openingIds: [] }); // a becomes a tee on the 40 cm host: start 20
    expect(doc.openings.d).toBeUndefined();
    assertDocInvariants(doc);
  });

  it('splitWall rejects degenerate parts, used ids and non-finite positions', () => {
    const doc = fixtureDoc.apartment();
    expect(rejects(doc, () => splitWall(doc, 'h1', 0, 'n'))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => splitWall(doc, 'h1', 300, 'n'))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => splitWall(doc, 'h1', 0.5, 'n'))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => splitWall(doc, 'h1', 299.5, 'n'))).toBe('DEGENERATE_WALL');
    expect(rejects(doc, () => splitWall(doc, 'h1', 100, 'h2'))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => splitWall(doc, 'h1', Number.NaN, 'n'))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => splitWall(doc, 'nope', 10, 'n'))).toBe('NOT_FOUND');
  });

  it('deleteStructure cascades openings; an unknown id changes nothing', () => {
    const doc = fixtureDoc.apartment();
    deleteStructure(doc, { wallIds: ['top'], openingIds: ['door-bath'] });
    expect(doc.walls.top).toBeUndefined();
    expect(Object.keys(doc.openings).sort()).toEqual(['door-bed', 'door-front', 'door-hall', 'win-3']);
    expect(rejects(doc, () => deleteStructure(doc, { wallIds: ['h1'], openingIds: ['ghost'] }))).toBe('NOT_FOUND');
    assertDocInvariants(doc);
  });
});

describe('updateSettings', () => {
  it('applies a partial patch (undefined ignored) and validates before writing', () => {
    const doc = fixtureDoc.empty();
    updateSettings(doc, { shadows: false, floorColor: '#112233', defaultWallHeightCm: undefined });
    expect(doc.settings).toMatchObject({ shadows: false, floorColor: '#112233', defaultWallHeightCm: 260 });
    expect(rejects(doc, () => updateSettings(doc, { shadows: true, dominantAngleDeg: 90 }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateSettings(doc, { defaultWallThicknessCm: 1 }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateSettings(doc, { planOpacityFurnish: Number.NaN }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateSettings(doc, { floorColor: '#ABCDEF' }))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateSettings(doc, { bogus: 1 } as never))).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => updateSettings(doc, { constructor: 1 } as never))).toBe('INVALID_ARGUMENT');
    assertDocInvariants(doc);
  });
});

describe('acceptDetection (R-17, R-20)', () => {
  const proposal = (extra: Partial<Parameters<typeof acceptDetection>[1]> = {}) => ({
    runId: 'run-1',
    walls: [
      { id: 'n1', a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, thicknessCm: 18, confidence: 0.9 },
      { id: 'n2', a: { x: 300, y: 0 }, b: { x: 300, y: 250 }, thicknessCm: 18, confidence: 0.4 },
    ],
    openings: [opening('o1', 'n1', 150, 90, { status: 'suggested', guessedType: 'door' })],
    medianThicknessCm: 18,
    dominantAngleDeg: 3.5,
    ...extra,
  });

  it('writes auto walls with confidence and run id, suggested openings, and the first-accept settings', () => {
    const doc = fixtureDoc.empty();
    const report = acceptDetection(doc, proposal());
    expect(wallOf(doc, 'n2')).toMatchObject({
      source: 'auto',
      confidence: 0.4,
      detectionRunId: 'run-1',
      thicknessCm: 18,
    });
    expect(openingOf(doc, 'o1')).toMatchObject({
      status: 'suggested',
      offsetCm: 150,
      widthCm: 90,
      guessedType: 'door',
    });
    expect(doc.settings).toMatchObject({
      defaultWallThicknessCm: 18,
      dominantAngleDeg: 3.5,
      firstDetectionAccepted: true,
    });
    expect(report).toMatchObject({ droppedWallIds: [], skippedOpeningIds: [] });
    expect(buildTopology(doc.walls).ends.n1?.b.kind).toBe('node');
    assertDocInvariants(doc);
  });

  it('a second accept leaves the thickness, angle and flag alone and never moves existing walls', () => {
    const doc = fixtureDoc.empty();
    acceptDetection(doc, proposal());
    const walls = structuredClone(doc.walls);
    acceptDetection(doc, {
      ...proposal({ medianThicknessCm: 30, dominantAngleDeg: 40, openings: [] }),
      runId: 'run-2',
      walls: [{ id: 'm1', a: { x: 300.2, y: 250 }, b: { x: 0, y: 250 }, thicknessCm: 30, confidence: 1 }],
    });
    expect(doc.settings).toMatchObject({ defaultWallThicknessCm: 18, dominantAngleDeg: 3.5 });
    for (const [id, w] of Object.entries(walls)) expect(doc.walls[id]).toEqual(w);
    expect(pt(doc, 'm1', 'a')).toEqual({ x: 300, y: 250 });
    expect(wallOf(doc, 'm1').detectionRunId).toBe('run-2');
  });

  it('drops short walls and the openings of dropped or unknown walls; NO_ROOM openings are skipped and reported', () => {
    const doc = fixtureDoc.empty();
    const report = acceptDetection(
      doc,
      proposal({
        walls: [
          { id: 'n1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, thicknessCm: 10, confidence: 1 },
          { id: 'gone', a: { x: 5, y: 5 }, b: { x: 5, y: 5.4 }, thicknessCm: 10, confidence: 1 },
        ],
        openings: [
          opening('keep', 'n1', 50, 90, { status: 'suggested' }),
          opening('full', 'n1', 50, 80, { status: 'suggested' }),
          opening('dropped', 'gone', 0.2, 30, { status: 'suggested' }),
          opening('stale', 'not-in-proposal', 50, 80, { status: 'suggested' }),
        ],
      }),
    );
    expect(report.droppedWallIds).toEqual(['gone']);
    expect(report.skippedOpeningIds.sort()).toEqual(['dropped', 'full', 'stale']);
    expect(Object.keys(doc.openings)).toEqual(['keep']);
    assertDocInvariants(doc);
  });

  it('an accept that writes no wall does not consume the first-accept flag', () => {
    const doc = fixtureDoc.empty();
    acceptDetection(doc, proposal({ walls: [], openings: [], medianThicknessCm: Number.NaN }));
    expect(doc.settings.firstDetectionAccepted).toBe(false);
    expect(doc.settings.defaultWallThicknessCm).toBe(12);
  });

  it('clamps an absurd thickness (reported) and normalises the angle into [0, 90)', () => {
    const doc = fixtureDoc.empty();
    const report = acceptDetection(
      doc,
      proposal({
        walls: [{ id: 'n1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, thicknessCm: 400, confidence: 1 }],
        openings: [],
        medianThicknessCm: 400,
        dominantAngleDeg: -30,
      }),
    );
    expect(report.clampedWallIds).toEqual(['n1']);
    expect(wallOf(doc, 'n1').thicknessCm).toBe(100);
    expect(doc.settings).toMatchObject({ defaultWallThicknessCm: 100, dominantAngleDeg: 60 });
  });

  it('is atomic: bad ids, bad numbers and bad openings change nothing', () => {
    const doc = fixtureDoc.withSuggestedOpenings();
    expect(
      rejects(doc, () => acceptDetection(doc, proposal({ walls: [{ ...proposal().walls[0], id: 'w1' } as never] }))),
    ).toBe('INVALID_ARGUMENT');
    expect(
      rejects(doc, () =>
        acceptDetection(doc, proposal({ openings: [opening('o', 'n1', Number.NaN, 80, { status: 'suggested' })] })),
      ),
    ).toBe('INVALID_ARGUMENT');
    expect(rejects(doc, () => acceptDetection(doc, proposal({ dominantAngleDeg: Number.NaN })))).toBe(
      'INVALID_ARGUMENT',
    );
    expect(
      rejects(doc, () =>
        acceptDetection(
          doc,
          proposal({ walls: [{ id: 'n1', a: { x: 0, y: 0 }, b: { x: 2e5, y: 0 }, thicknessCm: 10, confidence: 1 }] }),
        ),
      ),
    ).toBe('OUT_OF_WORLD');
    expect(
      rejects(doc, () =>
        acceptDetection(doc, proposal({ openings: [opening('c-door', 'n1', 100, 80, { status: 'suggested' })] })),
      ),
    ).toBe('INVALID_ARGUMENT');
  });
});

describe('snapDrawPoint (R-22)', () => {
  const doc = fixtureDoc.tJunction(); // host (0,0)-(400,0), stem (200,0)-(200,300)
  const geometry = computeWallGeometry(doc.walls, doc.openings);
  const base = { anchor: null, walls: doc.walls, geometry, dominantAngleDeg: 0, toleranceCm: 10, enabled: true };

  it('endpoint beats centre-line beats angle', () => {
    const e = snapDrawPoint({ ...base, point: { x: 204, y: 303 }, anchor: { x: 204, y: 400 } });
    expect(e.point).toEqual({ x: 200, y: 300 });
    expect(e.target).toEqual({ kind: 'endpoint', ref: { wallId: 'stem', end: 'b' } });
    const c = snapDrawPoint({ ...base, point: { x: 100, y: 4 }, anchor: { x: 100, y: 200 } });
    expect(c.point).toEqual({ x: 100, y: 0 });
    expect(c.target).toEqual({ kind: 'centreline', wallId: 'host', sCm: 100 });
    const a = snapDrawPoint({ ...base, point: { x: 100, y: 103 }, anchor: { x: 0, y: 100 } });
    expect(a.target).toEqual({ kind: 'angle', angleDeg: 0 });
    expect(a.point.y).toBeCloseTo(100, 9);
  });

  it('reports a node as its first member at the exact node point', () => {
    const room = fixtureDoc.lRoom();
    const geo = computeWallGeometry(room.walls, room.openings);
    const r = snapDrawPoint({ ...base, walls: room.walls, geometry: geo, point: { x: 400.2, y: 2 } });
    expect(r.point).toEqual({ x: 400, y: 0 });
    expect(r.target).toEqual({ kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } });
  });

  it('snaps to dominant + k * 45 degrees within 5 degrees and projects onto the ray', () => {
    const point = { x: 100 * Math.cos((47 * Math.PI) / 180), y: 100 * Math.sin((47 * Math.PI) / 180) };
    const r = snapDrawPoint({ ...base, point: { x: point.x + 1000, y: point.y + 1000 }, anchor: { x: 1000, y: 1000 } });
    expect(r.target).toEqual({ kind: 'angle', angleDeg: 45 });
    expect(r.point.x - 1000).toBeCloseTo(r.point.y - 1000, 9);
    const rotated = snapDrawPoint({
      ...base,
      dominantAngleDeg: 10,
      point: { x: 1100, y: 1000 + 100 * Math.tan((12 * Math.PI) / 180) },
      anchor: { x: 1000, y: 1000 },
    });
    expect(rotated.target).toEqual({ kind: 'angle', angleDeg: 10 });
    const off = snapDrawPoint({
      ...base,
      point: { x: 1100, y: 1000 + 100 * Math.tan((20 * Math.PI) / 180) },
      anchor: { x: 1000, y: 1000 },
    });
    expect(off.target).toBeNull();
    expect(off.point).toEqual({ x: 1100, y: 1000 + 100 * Math.tan((20 * Math.PI) / 180) });
  });

  it('Alt (disabled) and non-finite input return the point unchanged', () => {
    const p = { x: 200.5, y: 0.5 };
    expect(snapDrawPoint({ ...base, point: p, enabled: false })).toEqual({ point: p, target: null });
    const nan = snapDrawPoint({ ...base, point: { x: Number.NaN, y: 0 } });
    expect(nan.target).toBeNull();
  });
});

/** Doc-level invariants every op sequence must keep (A§9.2). */
function assertStructure(doc: ProjectDoc): void {
  assertDocInvariants(doc);
  const topo = buildTopology(doc.walls);
  for (const node of Object.values(topo.nodes)) {
    for (const m of node.members) expect((doc.walls[m.wallId] as Wall)[m.end]).toEqual(node.point);
  }
  expect(refitOpenings(structuredClone(doc))).toEqual({ shrunkOpeningIds: [], deletedOpeningIds: [] });
}

const STARTS: [string, () => ProjectDoc][] = [
  ['empty', fixtureDoc.empty],
  ['lRoom', fixtureDoc.lRoom],
  ['apartment', fixtureDoc.apartment],
  ['suggested openings', fixtureDoc.withSuggestedOpenings],
];

describe('random op sequences over WP-06 ops (A§9.2)', () => {
  for (const [name, make] of STARTS) {
    it(
      `every step keeps the doc valid, joined ends exactly equal and openings in their clear spans; a rejected step changes nothing (${name})`,
      () => {
        const start = make();
        assertStructure(start);
        fc.assert(
          fc.property(structureOpSequence(start), (steps) => {
            const doc = structuredClone(start);
            for (const step of steps) {
              const before = structuredClone(doc);
              try {
                step.apply(doc);
              } catch (e) {
                expect(e).toBeInstanceOf(DomainError);
                expect(doc).toEqual(before);
              }
              assertStructure(doc);
            }
          }),
          { numRuns: FC_RUNS },
        );
      },
      PROP_TIMEOUT_MS * 3,
    );
  }

  it(
    'through immer: patches stay at leaf level (no collection is reassigned) and drafts work',
    () => {
      const start = fixtureDoc.apartment();
      fc.assert(
        fc.property(structureOpSequence(start), (steps) => {
          let doc = start;
          for (const step of steps) {
            try {
              const [next, patches] = produceWithPatches(doc, (draft) => step.apply(draft));
              expect(patches.every((p) => p.path.length >= 2)).toBe(true);
              doc = next;
            } catch (e) {
              expect(e).toBeInstanceOf(DomainError);
            }
            assertStructure(doc);
          }
        }),
        { numRuns: Math.max(20, Math.floor(FC_RUNS / 2)) },
      );
    },
    PROP_TIMEOUT_MS * 3,
  );

  it(
    'is not vacuous: every op applies at least once, and a visible share of steps is rejected',
    () => {
      const applied = new Map<string, number>();
      let rejected = 0;
      let total = 0;
      fc.assert(
        fc.property(structureOpSequence(fixtureDoc.empty()), (steps) => {
          const doc = fixtureDoc.apartment();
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
      expect(rejected / total).toBeLessThan(0.6);
      expect([...applied.keys()].sort()).toEqual(
        [
          'acceptDetection',
          'applyHeightToAllWalls',
          'addWalls',
          'deleteStructure',
          'moveEndpoints',
          'moveWalls',
          'placeOpening',
          'setWallLength',
          'setWallProps',
          'splitWall',
          'updateOpening',
          'updateSettings',
        ].sort(),
      );
    },
    PROP_TIMEOUT_MS,
  );
});
