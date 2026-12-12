import { ITEM_DEPTH_RANGE, ITEM_HEIGHT_RANGE, ITEM_WIDTH_RANGE, type Range } from '../model/limits';
import type { Vec3 } from '../model/types';

export interface Box3Like {
  min: Vec3;
  max: Vec3;
}
export interface DimsCm {
  widthCm: number;
  depthCm: number;
  heightCm: number;
}

/** An axis whose oriented extent is below this (metres) is treated as flat and is not scaled. */
const MIN_EXTENT_M = 1e-4;
const MIN_PLAUSIBLE_CM = 1;
const MAX_PLAUSIBLE_CM = 2000;
const IMPLAUSIBLE_LONGEST_CM = 100;
/** A box whose longest side is below this (cm) has no usable ratios; rescaling it would overflow. */
const EMPTY_BOX_CM = 1e-9;

/**
 * R-35 steps 4-5. Returns the transform applied AFTER the orientation: first translate, then scale.
 * translate = (-cx, -minY, -cz); scale = (W/100/sx, H/100/sy, D/100/sz) (metres, X->W, Y->H, Z->D).
 * Zero-extent guard: an axis with extent < 1e-4 m (e.g. a flat rug plane) gets scale 1, never Infinity/NaN.
 */
export function normalizationTransform(orientedBoxM: Box3Like, dims: DimsCm): { translate: Vec3; scale: Vec3 } {
  const { min, max } = orientedBoxM;
  const axisScale = (extent: number, targetCm: number) => (extent < MIN_EXTENT_M ? 1 : targetCm / 100 / extent);
  return {
    // `+ 0` turns -0 into 0
    translate: [-(min[0] + max[0]) / 2 + 0, -min[1] + 0, -(min[2] + max[2]) / 2 + 0],
    scale: [
      axisScale(max[0] - min[0], dims.widthCm),
      axisScale(max[1] - min[1], dims.heightCm),
      axisScale(max[2] - min[2], dims.depthCm),
    ],
  };
}

const clampTo = (v: number, r: Range) => Math.min(r[1], Math.max(r[0], v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Prefill from oriented bbox x 100 (X -> W, Y -> H, Z -> D), rounded to 0.01 cm. Implausible if the longest side
 * is > 20 m or < 1 cm (or the box is empty or not finite): keep ratios, longest = 100 cm. Every value is then
 * clamped into its item range (a flat model gets H >= 1 cm), so the result is always a valid spec size.
 */
export function prefillDims(orientedBoxM: Box3Like): DimsCm & { implausible: boolean } {
  const { min, max } = orientedBoxM;
  let w = (max[0] - min[0]) * 100;
  let h = (max[1] - min[1]) * 100;
  let d = (max[2] - min[2]) * 100;
  const longest = Math.max(w, h, d);
  const implausible = !Number.isFinite(longest) || longest < MIN_PLAUSIBLE_CM || longest > MAX_PLAUSIBLE_CM;
  if (implausible) {
    if (Number.isFinite(longest) && longest > EMPTY_BOX_CM) {
      const k = IMPLAUSIBLE_LONGEST_CM / longest;
      [w, h, d] = [w * k, h * k, d * k];
    } else {
      [w, h, d] = [IMPLAUSIBLE_LONGEST_CM, IMPLAUSIBLE_LONGEST_CM, IMPLAUSIBLE_LONGEST_CM];
    }
  }
  return {
    widthCm: round2(clampTo(w, ITEM_WIDTH_RANGE)),
    depthCm: round2(clampTo(d, ITEM_DEPTH_RANGE)),
    heightCm: round2(clampTo(h, ITEM_HEIGHT_RANGE)),
    implausible,
  };
}

export const GLB_LIMITS = { maxBytes: 50 * 1024 ** 2, maxTriangles: 2_000_000, warnTriangles: 200_000 } as const;
