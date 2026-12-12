import { drawCalibrateOverlay } from '../../editor/tools/calibrate';
import { drawRegionOverlay } from '../../editor/tools/detectRegion';
import { drawOpeningPreviewOverlay } from '../../editor/tools/door';
import { drawMeasureOverlay } from '../../editor/tools/measure';
import type { ToolOverlayOf } from '../../editor/tools/types';
import { drawWallChainOverlay } from '../../editor/tools/wall';
import { PLAN_COLORS } from '../draw';
import type { Layer, RenderContext } from '../types';

/** The marquee rectangle is generic (every Select delegate uses it), so it is drawn here. */
export function drawMarqueeOverlay(rc: RenderContext, overlay: ToolOverlayOf<'marquee'>): void {
  const { ctx, vp } = rc;
  const a = vp.worldToScreen(overlay.a);
  const b = vp.worldToScreen(overlay.b);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(a.x - b.x);
  const h = Math.abs(a.y - b.y);
  ctx.fillStyle = PLAN_COLORS.marqueeFill;
  ctx.fillRect(x, y, w, h);
  ctx.lineWidth = 1;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
}

/** Tool overlays: dispatches per `overlay.kind` to the draw function each tool file exports. */
export const overlaysLayer: Layer = {
  id: 'overlays',
  target: 'scene',
  draw(rc) {
    const overlay = rc.input.overlay;
    if (!overlay) return;
    switch (overlay.kind) {
      case 'calibrate':
        return drawCalibrateOverlay(rc, overlay);
      case 'measure':
        return drawMeasureOverlay(rc, overlay);
      case 'wall-chain':
        return drawWallChainOverlay(rc, overlay);
      case 'opening-preview':
        return drawOpeningPreviewOverlay(rc, overlay);
      case 'marquee':
        return drawMarqueeOverlay(rc, overlay);
      case 'region':
        return drawRegionOverlay(rc, overlay);
    }
  },
};
