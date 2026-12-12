import { CATALOG } from '../items/catalog';
import { newPlacementFromSpec } from '../items/placement';
import { createDefaultDoc } from '../model/defaults';
import type { ItemSpec, Placement, ProjectDoc, Wall } from '../model/types';
import { structureFixtures } from './structure';

/** Placements are laid out on a grid with this pitch (cm), so default-size items never overlap each other. */
const GRID_PITCH_CM = 260;
const GRID_COLUMNS = 14;
const GRID_ORIGIN_CM = 150;

const pad = (n: number, width = 3) => String(n).padStart(width, '0');

function firstLayoutId(doc: ProjectDoc): string {
  const layouts = Object.values(doc.layouts).sort((a, b) => a.sortOrder - b.sortOrder);
  const first = layouts[0];
  if (!first) throw new Error('fixture base document has no layout');
  return first.id;
}

function catalogSpec(index: number): ItemSpec {
  const entry = CATALOG[index % CATALOG.length];
  if (!entry) throw new Error('empty catalog');
  return {
    name: entry.label,
    kind: 'catalog',
    catalogType: entry.type,
    modelAssetId: null,
    widthCm: entry.defaults.widthCm,
    depthCm: entry.defaults.depthCm,
    heightCm: entry.defaults.heightCm,
    elevationCm: 0,
    color: entry.defaultColor,
    collides: entry.collides,
    notes: '',
  };
}

function boxSpec(index: number): ItemSpec {
  return {
    name: `Box ${index}`,
    kind: 'box',
    catalogType: null,
    modelAssetId: null,
    widthCm: 50 + (index % 5) * 10,
    depthCm: 40 + (index % 4) * 10,
    heightCm: 30 + (index % 3) * 20,
    elevationCm: 0,
    color: '#c0c0c0',
    collides: true,
    notes: '',
  };
}

function modelSpec(index: number, assetCount: number): ItemSpec {
  return {
    name: `Model ${index}`,
    kind: 'model',
    catalogType: null,
    modelAssetId: `model-asset-${pad(index % assetCount, 2)}`,
    widthCm: 60 + (index % 4) * 10,
    depthCm: 60 + (index % 3) * 10,
    heightCm: 80 + (index % 5) * 10,
    elevationCm: 0,
    color: '#b0b0b0',
    collides: true,
    notes: '',
  };
}

export interface PlacementPlan {
  /** Total number of placements. */
  count: number;
  /** Number of GLB model placements (indices spread evenly through the list). */
  modelCount?: number;
}

/**
 * Adds `plan.count` deterministic placements to the first layout of `base` (returns a new doc). The first 19 are one
 * of each catalog type; after that catalog types repeat with a box item every 7th. Fixed ids `placement-NNN`.
 */
export function withPlacements(base: ProjectDoc, plan: PlacementPlan): ProjectDoc {
  const doc = structuredClone(base);
  const layoutId = firstLayoutId(doc);
  const modelCount = plan.modelCount ?? 0;
  const modelEvery = modelCount > 0 ? Math.floor(plan.count / modelCount) : 0;
  let modelsPlaced = 0;
  for (let i = 0; i < plan.count; i++) {
    const isModel = modelEvery > 0 && modelsPlaced < modelCount && i % modelEvery === modelEvery - 1;
    let spec: ItemSpec;
    if (isModel) {
      spec = modelSpec(modelsPlaced, 5);
      modelsPlaced++;
    } else if (i >= CATALOG.length && i % 7 === 0) {
      spec = boxSpec(i);
    } else {
      spec = catalogSpec(i);
    }
    const placement: Placement = newPlacementFromSpec(spec, {
      id: `placement-${pad(i)}`,
      layoutId,
      lineageId: `lineage-${pad(i)}`,
      libraryItemId: null,
      xCm: GRID_ORIGIN_CM + (i % GRID_COLUMNS) * GRID_PITCH_CM,
      yCm: GRID_ORIGIN_CM + Math.floor(i / GRID_COLUMNS) * GRID_PITCH_CM,
      rotationDeg: (i % 4) * 90,
      sortIndex: i,
    });
    doc.placements[placement.id] = placement;
  }
  return doc;
}

/** A lattice of rooms: 150 walls (the first 150 of a 10 x 9 node lattice, 400 cm pitch), all joints exact. */
function latticeWalls(count: number): Record<string, Wall> {
  const cols = 10;
  const rows = 9;
  const pitch = 400;
  const walls: Wall[] = [];
  const make = (ax: number, ay: number, bx: number, by: number): Wall => ({
    id: `wall-${pad(walls.length)}`,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thicknessCm: 12,
    heightCm: 260,
    source: 'manual',
    confidence: null,
    detectionRunId: null,
  });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) walls.push(make(c * pitch, r * pitch, (c + 1) * pitch, r * pitch));
  }
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows - 1; r++) walls.push(make(c * pitch, r * pitch, c * pitch, (r + 1) * pitch));
  }
  return Object.fromEntries(walls.slice(0, count).map((w) => [w.id, w]));
}

export const itemFixtures: {
  /** apartment + n placements incl. all catalog types */
  furnished(n: number): ProjectDoc;
  /** 150 walls, 200 placements incl. 20 model placements (N-01) */
  n01(): ProjectDoc;
} = {
  furnished: (n) => withPlacements(structureFixtures.apartment(), { count: n }),
  n01: () => {
    const base = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });
    base.calibration = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 };
    base.walls = latticeWalls(150);
    return withPlacements(base, { count: 200, modelCount: 20 });
  },
};
