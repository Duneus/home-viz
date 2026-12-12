import { type Aabb, aabbOfPoints, aabbUnion } from '../geom/aabb';
import { footprintCorners } from '../items/footprint';
import type { Placement, Vec2 } from '../model/types';
import type { WallGeometry } from '../walls/geometry';

const EXPORT_MARGIN_CM = 50;

/**
 * R-63: walls U items + 50 cm. With no walls the content is the whole plan raster (origin (0, 0), `rasterWorld` in
 * cm) plus the items; with neither, a 100 x 100 cm square around the origin.
 */
export function planExportBounds(
  geo: WallGeometry,
  placements: readonly Placement[],
  rasterWorld: { widthCm: number; heightCm: number } | null,
): { min: Vec2; max: Vec2 } {
  let box: Aabb | null = geo.bounds;
  if (!box && rasterWorld) {
    box = { min: { x: 0, y: 0 }, max: { x: rasterWorld.widthCm, y: rasterWorld.heightCm } };
  }
  for (const p of placements) {
    const corners = footprintCorners(p, { xCm: p.xCm, yCm: p.yCm, rotationDeg: p.rotationDeg });
    const b = aabbOfPoints(corners);
    box = box ? aabbUnion(box, b) : b;
  }
  const { min, max } = box ?? { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } };
  return {
    min: { x: min.x - EXPORT_MARGIN_CM, y: min.y - EXPORT_MARGIN_CM },
    max: { x: max.x + EXPORT_MARGIN_CM, y: max.y + EXPORT_MARGIN_CM },
  };
}
