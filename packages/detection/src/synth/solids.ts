import { computeWallGeometry, type Opening, type Vec2, type Wall } from '@hvm/domain';
import type { LayoutOpening, LayoutWall } from './layout';

/**
 * What the generator rasterizes for the walls (A§5.5 `drawWalls`): the domain wall solids of `computeWallGeometry`,
 * so the ground truth matches the contract (mitred corners, tee trims, free-end caps). Openings are passed as
 * confirmed, which makes the domain cut them out of the band: each wall contributes its `pieces`.
 */
export interface WallSolid {
  wall: number;
  poly: Vec2[]; // cm
  /** drawn in the light tone of the `light-fill` variant */
  light: boolean;
}

const HEIGHT_CM = 250;

export function wallSolids(walls: readonly LayoutWall[], openings: readonly LayoutOpening[]): WallSolid[] {
  const wallRec: Record<string, Wall> = {};
  walls.forEach((w, i) => {
    wallRec[`w${i}`] = {
      id: `w${i}`,
      a: w.a,
      b: w.b,
      thicknessCm: w.thicknessCm,
      heightCm: HEIGHT_CM,
      source: 'manual',
      confidence: null,
      detectionRunId: null,
    };
  });
  const openingRec: Record<string, Opening> = {};
  openings.forEach((o, i) => {
    openingRec[`o${i}`] = {
      id: `o${i}`,
      wallId: `w${o.wall}`,
      type: o.type,
      status: 'confirmed',
      offsetCm: o.offsetCm,
      widthCm: o.widthCm,
      heightCm: o.type === 'window' ? 120 : 205,
      sillCm: o.type === 'window' ? 90 : 0,
      hinge: o.hinge,
      swing: o.swing === 1 ? 'left' : 'right',
      guessedType: null,
    };
  });
  const geo = computeWallGeometry(wallRec, openingRec);
  const out: WallSolid[] = [];
  walls.forEach((w, i) => {
    const solid = geo.solids[`w${i}`];
    if (!solid) return;
    for (const poly of solid.pieces) out.push({ wall: i, poly, light: w.kind === 'interior' });
  });
  return out;
}
