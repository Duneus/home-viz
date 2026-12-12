import { ProjectDocSchema } from '@hvm/shared';
import * as fc from 'fast-check';
import { enablePatches, produceWithPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  addPlacements,
  createDefaultDoc,
  createLayout,
  DomainError,
  deleteLayout,
  deletePlacements,
  diffLayouts,
  duplicateLayout,
  duplicatePlacements,
  footprintCorners,
  type Id,
  type Placement,
  type ProjectDoc,
  renameLayout,
  rotatePlacements,
  setPoses,
  updatePlacements,
} from '../src';
import { fixtureDoc, itemOpSequence } from '../src/testing';
import { withPlacements } from '../src/testing/items';

enablePatches();

const CREATED_AT = '2026-01-01T00:00:00.000Z';
const base = (count: number) =>
  withPlacements(createDefaultDoc({ layoutId: 'layout-1', createdAt: CREATED_AT }), { count });

/** ProjectDocSchema.parse (which rejects NaN/Infinity) plus an explicit walk over every number. */
function assertValid(doc: ProjectDoc): void {
  ProjectDocSchema.parse(doc);
  const walk = (v: unknown): void => {
    if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(doc);
}

const inLayout = (doc: ProjectDoc, layoutId: Id): Placement[] =>
  Object.values(doc.placements).filter((p) => p.layoutId === layoutId);

function code(fn: () => void): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return undefined;
}

describe('item ops', () => {
  it('duplicatePlacements: offset 20, new id and NEW lineage, on top, unlocked', () => {
    const doc = base(3);
    const src = doc.placements['placement-001'] as Placement;
    src.locked = true;
    duplicatePlacements(doc, [{ sourceId: src.id, newId: 'copy', newLineageId: 'lineage-copy' }]);
    const copy = doc.placements.copy as Placement;
    expect(copy.lineageId).toBe('lineage-copy');
    expect(copy.lineageId).not.toBe(src.lineageId);
    expect([copy.xCm, copy.yCm]).toEqual([src.xCm + 20, src.yCm + 20]);
    expect(copy.sortIndex).toBe(3);
    expect(copy.locked).toBe(false);
    expect(copy.name).toBe(src.name);
    expect(code(() => duplicatePlacements(doc, [{ sourceId: src.id, newId: 'x', newLineageId: src.lineageId }]))).toBe(
      'INVALID_ARGUMENT',
    );
    assertValid(doc);
  });

  it('rotatePlacements group: 90 degrees about the centre of the footprint bbox, 4 turns return exactly', () => {
    const doc = base(0);
    const spec = {
      name: 'b',
      kind: 'box' as const,
      catalogType: null,
      modelAssetId: null,
      widthCm: 100,
      depthCm: 40,
      heightCm: 50,
      elevationCm: 0,
      color: '#aabbcc',
      collides: true,
      notes: '',
    };
    const mk = (id: string, x: number, y: number): Placement => ({
      ...spec,
      id,
      layoutId: 'layout-1',
      lineageId: `l-${id}`,
      libraryItemId: null,
      xCm: x,
      yCm: y,
      rotationDeg: 0,
      lockProportions: false,
      locked: false,
      sortIndex: 0,
    });
    addPlacements(doc, [mk('a', 100, 100), mk('b', 400, 100)]);
    // bbox: x [50, 450], y [80, 120] -> centre (250, 100)
    rotatePlacements(doc, ['a', 'b'], 90, 'group');
    const a = doc.placements.a as Placement;
    const b = doc.placements.b as Placement;
    expect([a.xCm, a.yCm, a.rotationDeg]).toEqual([250, -50, 90]);
    expect([b.xCm, b.yCm, b.rotationDeg]).toEqual([250, 250, 90]);
    // the bbox centre of the rotated group is unchanged
    const xs: number[] = [];
    const ys: number[] = [];
    for (const p of [a, b]) {
      for (const c of footprintCorners(p, p)) {
        xs.push(c.x);
        ys.push(c.y);
      }
    }
    expect([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]).toEqual([250, 100]);
    rotatePlacements(doc, ['a', 'b'], 90, 'group');
    rotatePlacements(doc, ['a', 'b'], 90, 'group');
    rotatePlacements(doc, ['a', 'b'], 90, 'group');
    expect([a.xCm, a.yCm, a.rotationDeg]).toEqual([100, 100, 0]);
    expect([b.xCm, b.yCm, b.rotationDeg]).toEqual([400, 100, 0]);
  });

  it("rotatePlacements 'each' keeps centres; locked items are skipped; negative angle stays in [0, 360)", () => {
    const doc = base(3);
    updatePlacements(doc, { 'placement-002': { locked: true } });
    const before = structuredClone(doc.placements);
    rotatePlacements(doc, ['placement-000', 'placement-002'], -1e-20, 'each');
    expect(doc.placements['placement-002']).toEqual(before['placement-002']);
    const p = doc.placements['placement-000'] as Placement;
    expect([p.xCm, p.yCm]).toEqual([before['placement-000']?.xCm, before['placement-000']?.yCm]);
    expect(p.rotationDeg).toBeGreaterThanOrEqual(0);
    expect(p.rotationDeg).toBeLessThan(360);
    assertValid(doc);
  });

  it('setPoses normalises rotation, skips locked, rejects non-finite and out-of-world atomically', () => {
    const doc = base(3);
    updatePlacements(doc, { 'placement-001': { locked: true } });
    setPoses(doc, {
      'placement-000': { xCm: 5, yCm: 6, rotationDeg: -90 },
      'placement-001': { xCm: 9, yCm: 9, rotationDeg: 0 },
    });
    expect(doc.placements['placement-000']).toMatchObject({ xCm: 5, yCm: 6, rotationDeg: 270 });
    expect(doc.placements['placement-001']?.xCm).not.toBe(9);
    const snapshot = structuredClone(doc);
    expect(
      code(() =>
        setPoses(doc, {
          'placement-000': { xCm: 1, yCm: 1, rotationDeg: 0 },
          'placement-002': { xCm: Number.NaN, yCm: 1, rotationDeg: 0 },
        }),
      ),
    ).toBe('INVALID_ARGUMENT');
    expect(code(() => setPoses(doc, { 'placement-000': { xCm: 1e6, yCm: 1, rotationDeg: 0 } }))).toBe('OUT_OF_WORLD');
    expect(code(() => setPoses(doc, { nope: { xCm: 1, yCm: 1, rotationDeg: 0 } }))).toBe('NOT_FOUND');
    expect(doc).toEqual(snapshot);
  });

  it('updatePlacements validates ranges and kind consistency; addPlacements/deletePlacements errors', () => {
    const doc = base(2);
    const snapshot = structuredClone(doc);
    const p0 = 'placement-000';
    expect(code(() => updatePlacements(doc, { [p0]: { widthCm: 5 } }))).toBe('INVALID_ARGUMENT');
    expect(code(() => updatePlacements(doc, { [p0]: { color: 'red' } }))).toBe('INVALID_ARGUMENT');
    expect(code(() => updatePlacements(doc, { [p0]: { kind: 'model' } }))).toBe('INVALID_ARGUMENT');
    expect(code(() => updatePlacements(doc, { [p0]: { name: '' } }))).toBe('INVALID_ARGUMENT');
    expect(code(() => updatePlacements(doc, { [p0]: { lineageId: 'x' } as never }))).toBe('INVALID_ARGUMENT');
    expect(code(() => updatePlacements(doc, { missing: {} }))).toBe('NOT_FOUND');
    expect(code(() => deletePlacements(doc, [p0, 'missing']))).toBe('NOT_FOUND');
    const dupe = structuredClone(doc.placements[p0]) as Placement;
    expect(code(() => addPlacements(doc, [dupe]))).toBe('INVALID_ARGUMENT');
    expect(code(() => addPlacements(doc, [{ ...dupe, id: 'n', layoutId: 'nope' }]))).toBe('NOT_FOUND');
    expect(doc).toEqual(snapshot);
    updatePlacements(doc, { [p0]: { widthCm: 120, rotationDeg: 450 } });
    expect(doc.placements[p0]).toMatchObject({ widthCm: 120, rotationDeg: 90 });
    deletePlacements(doc, [p0]);
    expect(doc.placements[p0]).toBeUndefined();
  });
});

describe('layout ops', () => {
  it('createLayout / renameLayout validate; LAST_LAYOUT; deleteLayout cascades', () => {
    const doc = base(3);
    expect(code(() => deleteLayout(doc, 'layout-1'))).toBe('LAST_LAYOUT');
    expect(Object.keys(doc.placements)).toHaveLength(3);
    createLayout(doc, { id: 'layout-2', name: '  Second ', sortOrder: 1, createdAt: CREATED_AT });
    expect(doc.layouts['layout-2']?.name).toBe('Second');
    expect(code(() => createLayout(doc, { id: 'layout-2', name: 'x', sortOrder: 2, createdAt: CREATED_AT }))).toBe(
      'INVALID_ARGUMENT',
    );
    expect(code(() => renameLayout(doc, 'layout-2', '   '))).toBe('INVALID_ARGUMENT');
    expect(code(() => renameLayout(doc, 'nope', 'x'))).toBe('NOT_FOUND');
    renameLayout(doc, 'layout-2', 'Renamed');
    expect(doc.layouts['layout-2']?.name).toBe('Renamed');
    deleteLayout(doc, 'layout-1');
    expect(Object.keys(doc.placements)).toHaveLength(0);
    expect(Object.keys(doc.layouts)).toEqual(['layout-2']);
    expect(code(() => deleteLayout(doc, 'layout-2'))).toBe('LAST_LAYOUT');
    assertValid(doc);
  });

  it('duplicateLayout copies placements with the SAME lineageIds and fresh ids; diff is all unchanged', () => {
    const doc = base(6);
    const idMap = Object.fromEntries(Object.keys(doc.placements).map((id) => [id, `${id}-copy`]));
    duplicateLayout(doc, 'layout-1', { id: 'layout-2', name: 'Copy', sortOrder: 1, createdAt: CREATED_AT }, idMap);
    const a = inLayout(doc, 'layout-1');
    const b = inLayout(doc, 'layout-2');
    expect(b).toHaveLength(6);
    expect(b.map((p) => p.lineageId).sort()).toEqual(a.map((p) => p.lineageId).sort());
    expect(b.every((p) => p.id.endsWith('-copy'))).toBe(true);
    const diff = diffLayouts(a, b);
    expect(diff.unchanged).toHaveLength(6);
    expect([diff.onlyA, diff.onlyB, diff.changed].map((x) => x.length)).toEqual([0, 0, 0]);
    // editing the copy does not touch the source (snapshot semantics)
    updatePlacements(doc, { 'placement-000-copy': { widthCm: 300 } });
    expect(doc.placements['placement-000']?.widthCm).not.toBe(300);
    assertValid(doc);
  });

  it('duplicateLayout is atomic on a bad idMap or a missing source', () => {
    const doc = base(2);
    const snapshot = structuredClone(doc);
    const target = { id: 'layout-2', name: 'Copy', sortOrder: 1, createdAt: CREATED_AT };
    expect(code(() => duplicateLayout(doc, 'layout-1', target, { 'placement-000': 'a' }))).toBe('INVALID_ARGUMENT');
    expect(code(() => duplicateLayout(doc, 'layout-1', target, { 'placement-000': 'a', 'placement-001': 'a' }))).toBe(
      'INVALID_ARGUMENT',
    );
    expect(code(() => duplicateLayout(doc, 'layout-1', target, { 'placement-000': 'placement-001' }))).toBe(
      'INVALID_ARGUMENT',
    );
    expect(code(() => duplicateLayout(doc, 'nope', target, {}))).toBe('NOT_FOUND');
    expect(doc).toEqual(snapshot);
  });
});

describe('diffLayouts', () => {
  it('twoLayouts fixture: moved, rotated, resized, unchanged, onlyA, onlyB', () => {
    const doc = fixtureDoc.twoLayouts();
    assertValid(doc);
    const d = diffLayouts(inLayout(doc, 'layout-a'), inLayout(doc, 'layout-b'));
    const flags = d.changed.map((c) => [c.a.id, c.moved, c.rotated, c.resized]);
    expect(flags).toEqual([
      ['placement-000', true, false, false],
      ['placement-001', false, true, false],
      ['placement-002', false, false, true],
    ]);
    expect(d.unchanged.map((u) => u.a.id)).toEqual(['placement-004']);
    expect(d.onlyA.map((p) => p.id)).toEqual(['placement-003']);
    expect(d.onlyB.map((p) => p.id)).toEqual(['extra']);
  });

  it('deleted middle layout: A -> B -> C, delete B, diff A/C still matches by lineage', () => {
    const doc = fixtureDoc.threeLayoutLineage();
    assertValid(doc);
    deleteLayout(doc, 'layout-b');
    assertValid(doc);
    const d = diffLayouts(inLayout(doc, 'layout-a'), inLayout(doc, 'layout-c'));
    expect(d.onlyA).toHaveLength(0);
    expect(d.onlyB).toHaveLength(0);
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0]).toMatchObject({ moved: true, rotated: false, resized: false });
    expect(d.changed[0]?.a.id).toBe('placement-000');
    expect(d.unchanged).toHaveLength(3);
  });

  it('thresholds: exactly 1 cm / 0.5 degrees is unchanged; angles compare circularly', () => {
    const doc = base(1);
    const a = doc.placements['placement-000'] as Placement;
    const at = (patch: Partial<Placement>): Placement => ({ ...a, id: 'b', ...patch });
    expect(diffLayouts([a], [at({ xCm: a.xCm + 1 })]).unchanged).toHaveLength(1);
    expect(diffLayouts([a], [at({ xCm: a.xCm + 1.01 })]).changed[0]?.moved).toBe(true);
    const r = { ...a, rotationDeg: 359.8 };
    expect(diffLayouts([r], [at({ rotationDeg: 0.2 })]).unchanged).toHaveLength(1);
    expect(diffLayouts([r], [at({ rotationDeg: 0.4 })]).changed[0]?.rotated).toBe(true);
  });

  it('several placements of one lineage pair in sortIndex order; the surplus is only-in-A / only-in-B', () => {
    const doc = base(1);
    const src = doc.placements['placement-000'] as Placement;
    const mk = (id: string, sortIndex: number, xCm: number): Placement => ({ ...src, id, sortIndex, xCm });
    const A = [mk('a2', 2, 200), mk('a1', 1, 100), mk('a3', 3, 300)];
    const B = [mk('b2', 20, 200), mk('b1', 10, 100)];
    const d = diffLayouts(A, B);
    expect(d.unchanged.map((u) => [u.a.id, u.b.id])).toEqual([
      ['a1', 'b1'],
      ['a2', 'b2'],
    ]);
    expect(d.onlyA.map((p) => p.id)).toEqual(['a3']);
    expect(diffLayouts(B, A).onlyB.map((p) => p.id)).toEqual(['a3']);
    expect(diffLayouts([], [])).toEqual({ onlyA: [], onlyB: [], changed: [], unchanged: [] });
  });
});

describe('property: random sequences of item and layout ops', () => {
  const docs: [string, ProjectDoc][] = [
    ['empty', createDefaultDoc({ layoutId: 'layout-1', createdAt: CREATED_AT })],
    ['furnished', base(12)],
    ['two layouts', fixtureDoc.twoLayouts()],
  ];

  for (const [name, start] of docs) {
    it(`doc stays schema-valid and finite after every step (${name}); a rejected step changes nothing`, () => {
      assertValid(start);
      fc.assert(
        fc.property(itemOpSequence(start), (steps) => {
          const doc = structuredClone(start);
          for (const step of steps) {
            const before = structuredClone(doc);
            try {
              step.apply(doc);
            } catch (e) {
              expect(e).toBeInstanceOf(DomainError);
              expect(doc).toEqual(before);
            }
            assertValid(doc);
          }
        }),
        { numRuns: 150 },
      );
    });
  }

  it('through immer: patches stay at leaf level (no collection is reassigned)', () => {
    const start = base(8);
    fc.assert(
      fc.property(itemOpSequence(start), (steps) => {
        let doc = start;
        for (const step of steps) {
          try {
            const [next, patches] = produceWithPatches(doc, (draft) => step.apply(draft));
            expect(patches.every((p) => p.path.length >= 2)).toBe(true);
            doc = next;
          } catch (e) {
            expect(e).toBeInstanceOf(DomainError);
          }
          assertValid(doc);
        }
      }),
      { numRuns: 60 },
    );
  });

  it('is not vacuous: most steps apply, a visible share is rejected, every op label occurs', () => {
    const start = base(12);
    const applied = new Map<string, number>();
    let rejected = 0;
    let total = 0;
    fc.assert(
      fc.property(itemOpSequence(start), (steps) => {
        const doc = structuredClone(start);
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
      // Fixed seed: this checks the generator's distribution, so it must not depend on luck.
      { numRuns: 100, seed: 20261212 },
    );
    expect(rejected / total).toBeGreaterThan(0.02);
    expect(rejected / total).toBeLessThan(0.6);
    expect([...applied.keys()].sort()).toEqual(
      [
        'add',
        'createLayout',
        'delete',
        'deleteLayout',
        'duplicate',
        'duplicateLayout',
        'lock',
        'move',
        'update',
        'renameLayout',
        'resize',
        'rotateEach',
        'rotateGroup',
      ].sort(),
    );
  });

  it('layouts never drop below one; placements always reference an existing layout', () => {
    fc.assert(
      fc.property(itemOpSequence(base(4)), (steps) => {
        const doc = base(4);
        for (const step of steps) {
          try {
            step.apply(doc);
          } catch {
            // rejected steps are covered above
          }
          expect(Object.keys(doc.layouts).length).toBeGreaterThanOrEqual(1);
          for (const p of Object.values(doc.placements)) expect(doc.layouts[p.layoutId]).toBeDefined();
        }
      }),
      { numRuns: 100 },
    );
  });
});
