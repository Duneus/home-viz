import { notImplemented } from '../model/errors';
import type { Vec3 } from '../model/types';

const WP = 'WP-05';

export interface Box3Like {
  min: Vec3;
  max: Vec3;
}
export interface DimsCm {
  widthCm: number;
  depthCm: number;
  heightCm: number;
}

/**
 * R-35 steps 4-5. Returns the transform applied AFTER the orientation: first translate, then scale.
 * translate = (-cx, -minY, -cz); scale = (W/100/sx, H/100/sy, D/100/sz) (metres, X->W, Y->H, Z->D).
 * Zero-extent guard: an axis with extent < 1e-4 m (e.g. a flat rug plane) gets scale 1, never Infinity/NaN.
 */
export const normalizationTransform: (orientedBoxM: Box3Like, dims: DimsCm) => { translate: Vec3; scale: Vec3 } = () =>
  notImplemented('normalizationTransform', WP);

/** Prefill from oriented bbox x 100. Implausible if longest side > 20 m or < 1 cm: keep ratios, longest = 100 cm. */
export const prefillDims: (orientedBoxM: Box3Like) => DimsCm & { implausible: boolean } = () =>
  notImplemented('prefillDims', WP);

export const GLB_LIMITS = { maxBytes: 50 * 1024 ** 2, maxTriangles: 2_000_000, warnTriangles: 200_000 } as const;
