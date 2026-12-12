import type { RectPx } from '@hvm/domain';

/** The ROI as whole raster px inside the plan; an empty or off-plan box becomes the whole plan. */
export function clampRoi(roi: RectPx, plan: { widthPx: number; heightPx: number }): RectPx {
  const x = Math.min(Math.max(0, Math.floor(roi.x)), plan.widthPx - 1);
  const y = Math.min(Math.max(0, Math.floor(roi.y)), plan.heightPx - 1);
  const width = Math.min(Math.ceil(roi.x + roi.width), plan.widthPx) - x;
  const height = Math.min(Math.ceil(roi.y + roi.height), plan.heightPx) - y;
  if (!(width >= 1) || !(height >= 1)) return { x: 0, y: 0, width: plan.widthPx, height: plan.heightPx };
  return { x, y, width, height };
}

export const isWholePlan = (roi: RectPx, plan: { widthPx: number; heightPx: number }): boolean =>
  roi.x <= 0 && roi.y <= 0 && roi.width >= plan.widthPx && roi.height >= plan.heightPx;
