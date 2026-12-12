import type { Layer } from '../types';

/**
 * "Show what the detector sees" (R-16): the wall mask, built and tinted in the worker, drawn at its working
 * resolution over the plan. Shown on request, and automatically when a run failed. Never part of an export.
 */
export const maskLayer: Layer = {
  id: 'mask',
  target: 'scene',
  draw(rc) {
    const { ctx, vp, input } = rc;
    const preview = input.proposal?.maskPreview;
    if (!preview || !input.showMask || input.decor) return;
    const { bitmap, toWorld } = preview;
    const a = vp.worldToScreen(toWorld.originCm);
    const b = vp.worldToScreen({
      x: toWorld.originCm.x + bitmap.width * toWorld.cmPerWorkPx,
      y: toWorld.originCm.y + bitmap.height * toWorld.cmPerWorkPx,
    });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, a.x, a.y, b.x - a.x, b.y - a.y);
  },
};
