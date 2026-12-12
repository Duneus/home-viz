import { newPlacementFromSpec } from '../items/placement';
import { createDefaultDoc } from '../model/defaults';
import type { Id, ProjectDoc } from '../model/types';
import { addPlacements, deletePlacements, rotatePlacements, setPoses, updatePlacements } from '../ops/items';
import { duplicateLayout } from '../ops/layouts';
import { withPlacements } from './items';

const CREATED_AT = '2026-01-01T00:00:00.000Z';

function baseDoc(layoutId: Id, layoutName: string, count: number): ProjectDoc {
  return withPlacements(createDefaultDoc({ layoutId, layoutName, createdAt: CREATED_AT }), { count });
}

/** Copies a layout with ops; copy ids are `<source id>@<layout id>`. */
function copyLayout(doc: ProjectDoc, sourceId: Id, id: Id, name: string): void {
  const idMap: Record<Id, Id> = {};
  for (const p of Object.values(doc.placements)) {
    if (p.layoutId === sourceId) idMap[p.id] = `${p.id}@${id}`;
  }
  const sortOrder = 1 + Math.max(...Object.values(doc.layouts).map((l) => l.sortOrder));
  duplicateLayout(doc, sourceId, { id, name, sortOrder, createdAt: CREATED_AT }, idMap);
}

export const layoutFixtures: {
  /**
   * `layout-a` (5 catalog placements `placement-000..004`) and `layout-b`, its duplicate (same lineageIds) rearranged:
   * 000 moved 50 cm, 001 rotated 90 degrees, 002 widened by 30 cm, 003 deleted, and a new item (`extra`) added.
   * Diff A to B: 1 moved, 1 rotated, 1 resized, 1 unchanged (004), onlyA = 003, onlyB = extra.
   */
  twoLayouts(): ProjectDoc;
  /**
   * A (`layout-a`, 4 placements) -> B (`layout-b`, duplicate of A) -> C (`layout-c`, duplicate of B with the first item
   * moved 100 cm). All three share lineageIds, so deleting B and diffing A with C must still match item for item.
   */
  threeLayoutLineage(): ProjectDoc;
} = {
  twoLayouts: () => {
    const doc = baseDoc('layout-a', 'Layout A', 5);
    copyLayout(doc, 'layout-a', 'layout-b', 'Layout B');
    const inB = (n: number) => `placement-00${n}@layout-b`;
    const moved = doc.placements[inB(0)];
    const widened = doc.placements[inB(2)];
    if (!moved || !widened) throw new Error('fixture: missing placement');
    setPoses(doc, { [moved.id]: { xCm: moved.xCm + 50, yCm: moved.yCm, rotationDeg: moved.rotationDeg } });
    rotatePlacements(doc, [inB(1)], 90, 'each');
    updatePlacements(doc, { [inB(2)]: { widthCm: widened.widthCm + 30 } });
    deletePlacements(doc, [inB(3)]);
    addPlacements(doc, [
      newPlacementFromSpec(
        { ...widened, name: 'Extra box', kind: 'box', catalogType: null, modelAssetId: null },
        {
          id: 'extra',
          layoutId: 'layout-b',
          lineageId: 'lineage-extra',
          libraryItemId: null,
          xCm: 1500,
          yCm: 1500,
          sortIndex: 10,
        },
      ),
    ]);
    return doc;
  },
  threeLayoutLineage: () => {
    const doc = baseDoc('layout-a', 'A', 4);
    copyLayout(doc, 'layout-a', 'layout-b', 'B');
    copyLayout(doc, 'layout-b', 'layout-c', 'C');
    const first = doc.placements['placement-000@layout-b@layout-c'];
    if (!first) throw new Error('fixture: missing placement');
    setPoses(doc, { [first.id]: { xCm: first.xCm + 100, yCm: first.yCm, rotationDeg: first.rotationDeg } });
    return doc;
  },
};
