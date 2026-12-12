export type Png2dScale = 1 | 2 | 4;
export const PNG2D_SCALES: readonly Png2dScale[] = [1, 2, 4];

export interface Png2dOptions {
  /** The plan image under the walls. */
  image: boolean;
  /** Item names on the plan. */
  labels: boolean;
  /** Numbered legend beside the plan (and the numbers on the items). */
  legend: boolean;
  /** Pixels per cm. */
  pxPerCm: Png2dScale;
}

/** The longest side of the picture never exceeds this (a 8000 x 8000 RGBA buffer is already 256 MB). */
export const MAX_PNG2D_SIDE_PX = 8000;

export interface Png2dSize {
  width: number;
  height: number;
  /** Pixels per cm actually used: lower than asked when the longest side would pass the cap (R-63). */
  effectivePxPerCm: number;
  capped: boolean;
}

/** `layoutWidth` x `layoutHeight` export units (1 unit = 1 cm of plan) at `pxPerCm`, the longest side capped. */
export function png2dSize(layoutWidth: number, layoutHeight: number, pxPerCm: number): Png2dSize {
  const longest = Math.max(layoutWidth, layoutHeight, 1);
  const effectivePxPerCm = Math.min(pxPerCm, MAX_PNG2D_SIDE_PX / longest);
  return {
    width: Math.max(1, Math.round(layoutWidth * effectivePxPerCm)),
    height: Math.max(1, Math.round(layoutHeight * effectivePxPerCm)),
    effectivePxPerCm,
    capped: effectivePxPerCm < pxPerCm,
  };
}
