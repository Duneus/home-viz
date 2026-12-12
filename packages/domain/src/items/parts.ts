import type { CatalogType, ItemSpec, Vec3 } from '../model/types';

/**
 * Procedural parts in the ITEM-LOCAL 3D frame, cm:
 * x in [-W/2, W/2] (width), y in [0, H] (up), z in [-D/2, D/2] (depth), +z = FRONT (= plan local +y).
 * Box: center + size. Cylinder: axis along y, size = [diameter, height, diameter].
 * shade multiplies the item colour (0.5-1.2) so parts are distinguishable.
 */
export interface Part {
  shape: 'box' | 'cylinder';
  center: Vec3;
  size: Vec3;
  shade: number;
}

type PartsSpec = Pick<ItemSpec, 'kind' | 'catalogType' | 'widthCm' | 'depthCm' | 'heightCm'>;

/** Item box in the local frame: l/r = left/right (x), b/f = back/front (z), plus W, D, H. */
interface Frame {
  W: number;
  D: number;
  H: number;
  l: number;
  r: number;
  b: number;
  f: number;
}

/** A proportional size with an absolute clamp: always positive and always a fraction of `dim`. */
const prop = (dim: number, fraction: number, maxCm: number) => Math.min(dim * fraction, maxCm);

/** Box from its extents (min/max form keeps every part exactly inside the item box). */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, shade: number): Part {
  return {
    shape: 'box',
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    size: [x1 - x0, y1 - y0, z1 - z0],
    shade,
  };
}

function cylinder(cx: number, cz: number, diameter: number, y0: number, y1: number, shade: number): Part {
  return { shape: 'cylinder', center: [cx, (y0 + y1) / 2, cz], size: [diameter, y1 - y0, diameter], shade };
}

/** Thicknesses of the layered front of a cabinet-like body: panel (door/drawer face) and handle. */
function frontLayers(F: Frame) {
  const panel = prop(F.D, 0.04, 3);
  const handle = prop(F.D, 0.03, 2.5);
  return {
    bodyEnd: F.f - panel - handle,
    panelStart: F.f - panel - handle,
    panelEnd: F.f - handle,
    handleStart: F.f - handle,
  };
}

function bed(F: Frame, double: boolean): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const head = prop(D, 0.05, 8);
  const foot = prop(D, 0.03, 5);
  const side = prop(W, 0.03, 4);
  const mattressTop = H * 0.5;
  const pillowH = prop(H, 0.06, 10);
  const pillowD = prop(D, 0.15, 40);
  const pillowGap = prop(D, 0.02, 3);
  const usable = W - 2 * side;
  const pillowZ0 = b + head + pillowGap;
  const pillowCentres = double ? [-usable * 0.25, usable * 0.25] : [0];
  const pillowW = usable * (double ? 0.4 : 0.7);
  return [
    box(l, r, 0, H, b, b + head, 0.6), // headboard, full height at the back
    box(l, r, 0, H * 0.4, f - foot, f, 0.6), // footboard
    box(l, r, 0, H * 0.3, b + head, f - foot, 0.7), // frame
    box(l + side, r - side, H * 0.3, mattressTop, b + head, f - foot, 1.0), // mattress, top at 0.5 H
    ...pillowCentres.map((cx) =>
      box(cx - pillowW / 2, cx + pillowW / 2, mattressTop, mattressTop + pillowH, pillowZ0, pillowZ0 + pillowD, 1.2),
    ),
  ];
}

function seating(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const arm = prop(W, 0.12, 20);
  const back = prop(D, 0.25, 25);
  const usable = W - 2 * arm;
  const n = Math.max(1, Math.min(4, Math.round(usable / 70)));
  const gap = prop(usable, 0.02, 2);
  const cushionW = (usable - (n - 1) * gap) / n;
  const cushions: Part[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = l + arm + i * (cushionW + gap);
    cushions.push(box(x0, x0 + cushionW, H * 0.35, H * 0.5, b + back, f, 1.1));
  }
  return [
    box(l + arm, r - arm, 0, H * 0.35, b + back, f, 0.7), // seat base
    box(l + arm, r - arm, 0, H, b, b + back, 0.9), // backrest
    box(l, l + arm, 0, H * 0.65, b, f, 0.8), // left arm
    box(r - arm, r, 0, H * 0.65, b, f, 0.8), // right arm
    ...cushions,
  ];
}

function wardrobe(F: Frame): Part[] {
  const { W, H, l, r, b } = F;
  const L = frontLayers(F);
  const margin = prop(W, 0.01, 1.5);
  const gap = prop(W, 0.01, 1.5);
  const handleW = prop(W, 0.015, 2);
  const y0 = prop(H, 0.02, 4);
  const y1 = H - prop(H, 0.015, 3);
  const handleY = H * 0.45;
  return [
    box(l, r, 0, H, b, L.bodyEnd, 0.9),
    box(l + margin, -gap / 2, y0, y1, L.panelStart, L.panelEnd, 1.1),
    box(gap / 2, r - margin, y0, y1, L.panelStart, L.panelEnd, 1.1),
    box(-gap / 2 - handleW, -gap / 2, handleY, handleY + prop(H, 0.15, 30), L.handleStart, F.f, 0.6),
    box(gap / 2, gap / 2 + handleW, handleY, handleY + prop(H, 0.15, 30), L.handleStart, F.f, 0.6),
  ];
}

function chestOfDrawers(F: Frame): Part[] {
  const { W, H, l, r, b } = F;
  const L = frontLayers(F);
  const margin = prop(W, 0.02, 2);
  const knobW = prop(W, 0.1, 8);
  const knobH = prop(H, 0.03, 3);
  const rows = 3;
  const rowH = (H * 0.92) / rows;
  const gap = prop(H, 0.01, 1.5);
  const parts: Part[] = [box(l, r, 0, H, b, L.bodyEnd, 0.9)];
  for (let i = 0; i < rows; i++) {
    const ya = H * 0.04 + i * rowH + gap / 2;
    const yb = H * 0.04 + (i + 1) * rowH - gap / 2;
    parts.push(box(l + margin, r - margin, ya, yb, L.panelStart, L.panelEnd, 1.1));
    const yc = (ya + yb) / 2;
    parts.push(box(-knobW / 2, knobW / 2, yc - knobH / 2, yc + knobH / 2, L.handleStart, F.f, 0.6));
  }
  return parts;
}

function bookshelf(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const shelves = Math.max(2, Math.min(6, Math.round(H / 35)));
  const side = prop(W, 0.05, 3);
  const backT = prop(D, 0.05, 1.5);
  const board = prop(H / shelves, 0.12, 3);
  const pitch = (H - board) / shelves;
  const inner = W - 2 * side;
  const parts: Part[] = [
    box(l, l + side, 0, H, b, f, 0.9),
    box(r - side, r, 0, H, b, f, 0.9),
    box(l + side, r - side, 0, H, b, b + backT, 0.7),
  ];
  for (let k = 0; k <= shelves; k++) {
    parts.push(box(l + side, r - side, k * pitch, k * pitch + board, b + backT, f, 1.0));
  }
  const books = [
    { at: 0.08, width: 0.2, height: 0.75, shade: 0.7 },
    { at: 0.35, width: 0.2, height: 0.6, shade: 1.15 },
    { at: 0.62, width: 0.2, height: 0.85, shade: 0.85 },
  ];
  for (let k = 0; k < shelves; k += 2) {
    const base = k * pitch + board;
    const gapH = pitch - board;
    for (const bk of books) {
      const x0 = l + side + inner * bk.at;
      parts.push(box(x0, x0 + inner * bk.width, base, base + gapH * bk.height, b + backT, f - D * 0.2, bk.shade));
    }
  }
  return parts;
}

function tvStand(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const plinth = prop(H, 0.1, 5);
  const top = prop(H, 0.1, 4);
  const block = prop(W, 0.3, 50);
  const panel = prop(D, 0.04, 3);
  const inset = prop(D, 0.05, 3);
  const shelf = prop(H, 0.08, 3);
  const backT = prop(D, 0.05, 2);
  const margin = prop(W, 0.01, 1.5);
  const marginY = prop(H, 0.01, 1.5);
  return [
    box(l, r, 0, plinth, b + inset, f - inset, 0.5),
    box(l, r, H - top, H, b, f, 0.8),
    box(l, l + block, plinth, H - top, b, f - panel, 0.9),
    box(r - block, r, plinth, H - top, b, f - panel, 0.9),
    box(l + margin, l + block - margin, plinth + marginY, H - top - marginY, f - panel, f, 1.1),
    box(r - block + margin, r - margin, plinth + marginY, H - top - marginY, f - panel, f, 1.1),
    box(l + block, r - block, plinth, plinth + shelf, b, f, 0.9),
    box(l + block, r - block, plinth, H - top, b, b + backT, 0.7),
  ];
}

function diningTable(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const top = prop(H, 0.08, 5);
  const leg = prop(Math.min(W, D), 0.07, 8);
  const legTop = H - top;
  return [
    box(l, r, legTop, H, b, f, 1.0),
    box(l, l + leg, 0, legTop, b, b + leg, 0.7),
    box(r - leg, r, 0, legTop, b, b + leg, 0.7),
    box(l, l + leg, 0, legTop, f - leg, f, 0.7),
    box(r - leg, r, 0, legTop, f - leg, f, 0.7),
  ];
}

function chair(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const seatTop = H * 0.5;
  const seat = prop(H, 0.06, 5);
  const leg = prop(Math.min(W, D), 0.1, 5);
  const backT = prop(D, 0.08, 4);
  const legTop = seatTop - seat;
  return [
    box(l, r, legTop, seatTop, b, f, 1.0),
    box(l, l + leg, 0, legTop, b, b + leg, 0.7),
    box(r - leg, r, 0, legTop, b, b + leg, 0.7),
    box(l, l + leg, 0, legTop, f - leg, f, 0.7),
    box(r - leg, r, 0, legTop, f - leg, f, 0.7),
    box(l, l + leg, seatTop, H, b, b + leg, 0.7),
    box(r - leg, r, seatTop, H, b, b + leg, 0.7),
    box(l + leg, r - leg, H * 0.62, H * 0.95, b, b + backT, 0.9),
  ];
}

function desk(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const top = prop(H, 0.05, 4);
  const panel = prop(W, 0.04, 4);
  const pedestal = prop(W, 0.28, 45);
  const face = prop(D, 0.04, 3);
  const margin = prop(W, 0.01, 1.5);
  const marginY = prop(H, 0.01, 1.5);
  const backT = prop(D, 0.04, 2);
  const legTop = H - top;
  const fronts: Part[] = [];
  const rows = 2;
  for (let i = 0; i < rows; i++) {
    const ya = (legTop * i) / rows + marginY / 2;
    const yb = (legTop * (i + 1)) / rows - marginY / 2;
    fronts.push(box(r - pedestal + margin, r - margin, ya, yb, f - face, f, 1.1));
  }
  return [
    box(l, r, legTop, H, b, f, 1.0),
    box(l, l + panel, 0, legTop, b, f, 0.7),
    box(r - pedestal, r, 0, legTop, b, f - face, 0.85),
    box(l + panel, r - pedestal, H * 0.35, legTop, b, b + backT, 0.8),
    ...fronts,
  ];
}

function fridge(F: Frame): Part[] {
  const { W, H, l, r, b } = F;
  const L = frontLayers(F);
  const margin = prop(W, 0.02, 2);
  const marginY = prop(H, 0.01, 2);
  const split = 0.7;
  const gap = prop(H, 0.005, 1);
  const handleW = prop(W, 0.04, 3);
  const handleX1 = r - margin - prop(W, 0.06, 5);
  return [
    box(l, r, 0, H, b, L.bodyEnd, 0.9),
    box(l + margin, r - margin, marginY, H * split - gap, L.panelStart, L.panelEnd, 1.1),
    box(l + margin, r - margin, H * split + gap, H - marginY, L.panelStart, L.panelEnd, 1.1),
    box(handleX1 - handleW, handleX1, H * 0.5, H * 0.64, L.handleStart, F.f, 0.6),
    box(handleX1 - handleW, handleX1, H * 0.72, H * 0.86, L.handleStart, F.f, 0.6),
  ];
}

function kitchenCabinet(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const L = frontLayers(F);
  const plinth = prop(H, 0.1, 10);
  const plinthInset = prop(D, 0.08, 6);
  const worktop = prop(H, 0.05, 4);
  const margin = prop(W, 0.02, 2);
  const marginY = prop(H, 0.01, 2);
  const handleW = prop(W, 0.04, 3);
  const handleH = prop(H, 0.15, 15);
  const bodyTop = H - worktop;
  const handleY1 = bodyTop - prop(H, 0.05, 5);
  return [
    box(l, r, 0, plinth, b, f - plinthInset, 0.5),
    box(l, r, plinth, bodyTop, b, L.bodyEnd, 0.9),
    box(l + margin, r - margin, plinth + marginY, bodyTop - marginY, L.panelStart, L.panelEnd, 1.1),
    box(r - margin - 2 * handleW, r - margin - handleW, handleY1 - handleH, handleY1, L.handleStart, f, 0.6),
    box(l, r, bodyTop, H, b, f, 0.6),
  ];
}

function washingMachine(F: Frame): Part[] {
  const { W, H, l, r, b } = F;
  const L = frontLayers(F);
  const stripMargin = prop(W, 0.06, 5);
  const window = Math.min(W, H) * 0.55;
  const windowY = H * 0.4;
  return [
    box(l, r, 0, H, b, L.bodyEnd, 0.9),
    box(l, r, 0, H, L.panelStart, L.panelEnd, 1.05),
    box(l + stripMargin, r - stripMargin, H * 0.82, H * 0.96, L.handleStart, F.f, 0.7),
    box(-window / 2, window / 2, windowY - window / 2, windowY + window / 2, L.handleStart, F.f, 0.5),
  ];
}

function bathtub(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const wall = prop(Math.min(W, D), 0.12, 10);
  const floor = H * 0.4;
  return [
    box(l, r, 0, floor, b, f, 0.9),
    box(l, r, floor, H, b, b + wall, 1.1),
    box(l, r, floor, H, f - wall, f, 1.1),
    box(l, l + wall, floor, H, b + wall, f - wall, 1.1),
    box(r - wall, r, floor, H, b + wall, f - wall, 1.1),
  ];
}

function toilet(F: Frame): Part[] {
  const { W, D, H, b, f } = F;
  const tankD = prop(D, 0.28, 22);
  const bowl = Math.min(W, D * 0.6);
  const seatTop = H * 0.45;
  const seat = prop(H, 0.08, 7);
  const seatCz = f - bowl / 2;
  return [
    box(-W * 0.45, W * 0.45, H * 0.4, H, b, b + tankD, 1.0),
    box(-W * 0.3, W * 0.3, 0, seatTop, b + D * 0.1, seatCz, 0.9),
    box(-bowl / 2, bowl / 2, seatTop, seatTop + seat, b + tankD, seatCz, 1.1),
    cylinder(0, seatCz, bowl, seatTop, seatTop + seat, 1.1),
  ];
}

function washBasin(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const slabBottom = H * 0.82;
  const slabTop = H * 0.9;
  const rim = prop(Math.min(W, D), 0.12, 6);
  return [
    box(-W * 0.15, W * 0.15, 0, slabBottom, b + D * 0.2, f - D * 0.2, 0.9),
    box(l, r, slabBottom, slabTop, b, f, 1.0),
    box(l, r, slabTop, H, b, b + rim, 1.1),
    box(l, r, slabTop, H, f - rim, f, 1.1),
    box(l, l + rim, slabTop, H, b + rim, f - rim, 1.1),
    box(r - rim, r, slabTop, H, b + rim, f - rim, 1.1),
  ];
}

function rug(F: Frame): Part[] {
  const { W, D, H, l, r, b, f } = F;
  const edge = prop(Math.min(W, D), 0.08, 12);
  return [
    box(l, r, 0, H, b, b + edge, 0.8),
    box(l, r, 0, H, f - edge, f, 0.8),
    box(l, l + edge, 0, H, b + edge, f - edge, 0.8),
    box(r - edge, r, 0, H, b + edge, f - edge, 0.8),
    box(l + edge, r - edge, 0, H, b + edge, f - edge, 1.0),
  ];
}

function plant(F: Frame): Part[] {
  const { W, D, H } = F;
  const m = Math.min(W, D);
  const pot = prop(H, 0.22, 40);
  return [
    cylinder(0, 0, m * 0.6, 0, pot, 0.6),
    cylinder(0, 0, prop(m, 0.1, 6), pot, H * 0.55, 0.7),
    cylinder(0, 0, m * 0.95, H * 0.45, H * 0.8, 0.9),
    cylinder(0, 0, m * 0.65, H * 0.7, H, 1.1),
  ];
}

const BUILDERS: Record<CatalogType, (F: Frame) => Part[]> = {
  'double-bed': (F) => bed(F, true),
  'single-bed': (F) => bed(F, false),
  sofa: seating,
  armchair: seating,
  wardrobe,
  'chest-of-drawers': chestOfDrawers,
  bookshelf,
  'tv-stand': tvStand,
  'dining-table': diningTable,
  chair,
  desk,
  fridge,
  'kitchen-cabinet': kitchenCabinet,
  'washing-machine': washingMachine,
  bathtub,
  toilet,
  'wash-basin': washBasin,
  rug,
  plant,
};

/**
 * 'box' -> one full box; 'model' -> [] (rendered from the GLB); 'catalog' -> per-type builder.
 * Geometry derives ONLY from W x D x H (R-30): proportional part sizes with absolute clamps, so every part is
 * positive and inside the W x D x H box from 10 x 10 x 1 up to 2000 x 2000 x 500.
 */
export function buildParts(spec: PartsSpec): Part[] {
  const { widthCm: W, depthCm: D, heightCm: H } = spec;
  if (spec.kind === 'model') return [];
  if (spec.kind === 'box' || spec.catalogType === null) {
    return [box(-W / 2, W / 2, 0, H, -D / 2, D / 2, 1)];
  }
  return BUILDERS[spec.catalogType]({ W, D, H, l: -W / 2, r: W / 2, b: -D / 2, f: D / 2 });
}
