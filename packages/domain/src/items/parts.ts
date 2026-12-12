import { notImplemented } from '../model/errors';
import type { ItemSpec, Vec3 } from '../model/types';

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

/**
 * 'box' -> one full box; 'model' -> [] (rendered from the GLB); 'catalog' -> per-type builder.
 * Geometry derives ONLY from W x D x H (R-30).
 */
export const buildParts: (spec: Pick<ItemSpec, 'kind' | 'catalogType' | 'widthCm' | 'depthCm' | 'heightCm'>) => Part[] =
  () => notImplemented('buildParts', 'WP-05');
