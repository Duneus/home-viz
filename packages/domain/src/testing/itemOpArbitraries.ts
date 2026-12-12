import type { Arbitrary } from 'fast-check';
import * as fc from 'fast-check';
import { CATALOG } from '../items/catalog';
import { newPlacementFromSpec } from '../items/placement';
import type { Id, ItemSpec, Layout, Placement, ProjectDoc } from '../model/types';
import {
  addPlacements,
  deletePlacements,
  duplicatePlacements,
  rotatePlacements,
  setPoses,
  updatePlacements,
} from '../ops/items';
import { createLayout, deleteLayout, duplicateLayout, renameLayout } from '../ops/layouts';

/** Random sequences over WP-08's own ops (items and layouts). Each step mutates a draft. */
export type ItemOpStep = { label: string; apply(doc: ProjectDoc): void };

const CREATED_AT = '2026-01-01T00:00:00.000Z';

/** Raw random numbers of one step; resolved against the document when the step is applied. */
interface Draw {
  pick: [number, number, number, number]; // fractions in [0, 1), choose existing entities
  nums: number[]; // coordinates and sizes, deliberately including out-of-range and non-finite values now and then
  flag: boolean;
  text: string;
}

const KINDS = [
  'add',
  'add',
  'move',
  'move',
  'rotateEach',
  'rotateGroup',
  'resize',
  'recolor',
  'lock',
  'duplicate',
  'delete',
  'createLayout',
  'duplicateLayout',
  'renameLayout',
  'deleteLayout',
] as const;
type Kind = (typeof KINDS)[number];

const coordinate = fc.oneof(
  { weight: 12, arbitrary: fc.double({ min: -5000, max: 5000, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(0, 100_000, -100_000, 100_001, 1e12, Number.NaN, Number.POSITIVE_INFINITY) },
);
const size = fc.oneof(
  { weight: 12, arbitrary: fc.double({ min: 10, max: 600, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(0, 9.99, 10, 2000, 2000.01, -5, Number.NaN, Number.NEGATIVE_INFINITY) },
);
const angle = fc.oneof(
  { weight: 12, arbitrary: fc.double({ min: -1000, max: 1000, noNaN: true }) },
  { weight: 3, arbitrary: fc.constantFrom(-1e-20, 90, 180, 270, 360, -90, 720.5) },
  { weight: 1, arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY) },
);

const fraction = fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true });

const draw: Arbitrary<Draw> = fc.record({
  pick: fc.tuple(fraction, fraction, fraction, fraction),
  nums: fc.tuple(coordinate, coordinate, size, size, size, angle).map((t) => [...t]),
  flag: fc.boolean(),
  text: fc.oneof(
    fc.constant(''),
    fc.constant('   '),
    fc.string({ minLength: 1, maxLength: 12 }),
    fc.string({ minLength: 81, maxLength: 90 }),
  ),
});

const command = fc.record({ kind: fc.constantFrom<Kind>(...KINDS), draw });

const pickOf = <T>(items: readonly T[], f: number): T | undefined =>
  items.length === 0 ? undefined : items[Math.min(items.length - 1, Math.floor(f * items.length))];

const sortedLayouts = (doc: ProjectDoc): Layout[] =>
  Object.values(doc.layouts).sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1));
const sortedPlacements = (doc: ProjectDoc): Placement[] =>
  Object.values(doc.placements).sort((a, b) => (a.id < b.id ? -1 : 1));

function specFor(n: number, d: Draw): ItemSpec {
  const entry = CATALOG[Math.floor(d.pick[2] * CATALOG.length)];
  if (!entry || n % 3 === 2) {
    return {
      name: d.text.length > 0 ? d.text : 'Box',
      kind: 'box',
      catalogType: null,
      modelAssetId: null,
      widthCm: d.nums[2] ?? 50,
      depthCm: d.nums[3] ?? 50,
      heightCm: d.nums[4] ?? 50,
      elevationCm: 0,
      color: '#aabbcc',
      collides: d.flag,
      notes: '',
    };
  }
  return {
    name: entry.label,
    kind: 'catalog',
    catalogType: entry.type,
    modelAssetId: null,
    ...entry.defaults,
    elevationCm: 0,
    color: entry.defaultColor,
    collides: entry.collides,
    notes: '',
  };
}

function toStep(kind: Kind, d: Draw, index: number): ItemOpStep {
  const uid = (suffix: string): Id => `s${index}-${suffix}`;
  const [x = 0, y = 0, w = 50, depth = 50, h = 50, deg = 0] = d.nums;
  const targetOf = (doc: ProjectDoc, f: number) => pickOf(sortedPlacements(doc), f);
  const group = (doc: ProjectDoc): Id[] => {
    const all = sortedPlacements(doc);
    const start = Math.floor(d.pick[0] * all.length);
    const count = 1 + Math.floor(d.pick[1] * 4);
    return all.slice(start, start + count).map((p) => p.id);
  };

  switch (kind) {
    case 'add':
      return {
        label: 'add',
        apply: (doc) => {
          const layout = pickOf(sortedLayouts(doc), d.pick[0]);
          if (!layout) return;
          addPlacements(doc, [
            newPlacementFromSpec(specFor(index, d), {
              id: uid('p'),
              layoutId: layout.id,
              lineageId: uid('l'),
              libraryItemId: null,
              xCm: x,
              yCm: y,
              rotationDeg: deg,
              sortIndex: Object.keys(doc.placements).length,
            }),
          ]);
        },
      };
    case 'move':
      return {
        label: 'move',
        apply: (doc) => {
          const ids = group(doc);
          const poses = Object.fromEntries(ids.map((id, i) => [id, { xCm: x + i * 7, yCm: y, rotationDeg: deg }]));
          setPoses(doc, poses);
        },
      };
    case 'rotateEach':
    case 'rotateGroup':
      return {
        label: kind,
        apply: (doc) => rotatePlacements(doc, group(doc), deg, kind === 'rotateGroup' ? 'group' : 'each'),
      };
    case 'resize':
      return {
        label: 'resize',
        apply: (doc) => {
          const p = targetOf(doc, d.pick[0]);
          if (p) updatePlacements(doc, { [p.id]: { widthCm: w, depthCm: depth, heightCm: h } });
        },
      };
    case 'recolor':
      return {
        label: 'update',
        apply: (doc) => {
          const p = targetOf(doc, d.pick[0]);
          if (p) updatePlacements(doc, { [p.id]: { name: d.text, elevationCm: h, color: d.flag ? '#00ff00' : 'red' } });
        },
      };
    case 'lock':
      return {
        label: 'lock',
        apply: (doc) => {
          const p = targetOf(doc, d.pick[0]);
          if (p) updatePlacements(doc, { [p.id]: { locked: d.flag, lockProportions: !d.flag } });
        },
      };
    case 'duplicate':
      return {
        label: 'duplicate',
        apply: (doc) => {
          const copies = group(doc).map((sourceId, i) => ({
            sourceId,
            newId: uid(`c${i}`),
            newLineageId: uid(`cl${i}`),
          }));
          duplicatePlacements(doc, copies, d.flag ? undefined : x);
        },
      };
    case 'delete':
      return { label: 'delete', apply: (doc) => deletePlacements(doc, group(doc)) };
    case 'createLayout':
      return {
        label: 'createLayout',
        apply: (doc) => createLayout(doc, { id: uid('layout'), name: d.text, sortOrder: x, createdAt: CREATED_AT }),
      };
    case 'duplicateLayout':
      return {
        label: 'duplicateLayout',
        apply: (doc) => {
          const source = pickOf(sortedLayouts(doc), d.pick[0]);
          if (!source) return;
          const idMap: Record<Id, Id> = {};
          for (const p of sortedPlacements(doc)) if (p.layoutId === source.id) idMap[p.id] = uid(`d-${p.id}`);
          duplicateLayout(
            doc,
            source.id,
            { id: uid('layout'), name: d.text, sortOrder: y, createdAt: CREATED_AT },
            idMap,
          );
        },
      };
    case 'renameLayout':
      return {
        label: 'renameLayout',
        apply: (doc) => {
          const l = pickOf(sortedLayouts(doc), d.pick[0]);
          if (l) renameLayout(doc, l.id, d.text);
        },
      };
    case 'deleteLayout':
      return {
        label: 'deleteLayout',
        apply: (doc) => {
          const l = pickOf(sortedLayouts(doc), d.pick[0]);
          if (l) deleteLayout(doc, l.id);
        },
      };
  }
}

/**
 * Up to 40 random steps (add, move, rotate each/group, resize, edit, lock, duplicate, delete placements; create,
 * duplicate, rename, delete layouts). Targets are picked from the document when a step is applied, and a share of the
 * inputs is invalid on purpose (NaN, out of the world, out of range): such a step must throw a `DomainError` and leave
 * the document unchanged. Ids derive from the step index, so a sequence is replayable.
 */
export const itemOpSequence = (_doc: ProjectDoc): Arbitrary<ItemOpStep[]> =>
  fc.array(command, { minLength: 1, maxLength: 40 }).map((cmds) => cmds.map((c, i) => toStep(c.kind, c.draw, i)));
