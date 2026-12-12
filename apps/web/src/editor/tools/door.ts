import { pointOnWall } from '@hvm/domain';
import { PLAN_COLORS } from '../../plan2d/draw';
import { drawOpeningSymbol } from '../../plan2d/layers/openings';
import { addPolygon } from '../../plan2d/layers/structureDraw';
import type { RenderContext } from '../../plan2d/types';
import { createOpeningTool, planOpening, previewExtras } from './openingTool';
import type { ToolOverlayOf } from './types';

/** Places a door on a wall (R-24); with Shift held, a passage. */
export const doorTool = createOpeningTool('door');

/** Draws `overlay.kind === 'opening-preview'` for both the door and the window tool (called by layers/overlays.ts). */
export function drawOpeningPreviewOverlay(rc: RenderContext, overlay: ToolOverlayOf<'opening-preview'>): void {
  const { doc } = rc.input;
  const wall = doc.walls[overlay.wallId];
  if (!wall) return;
  const swing = previewExtras(overlay)?.swing ?? 'left';
  const opening = planOpening(doc, wall, overlay.type, overlay.offsetCm, swing);
  if (!opening) return;
  const s0 = opening.offsetCm - opening.widthCm / 2;
  const s1 = opening.offsetCm + opening.widthCm / 2;
  const quad = [
    pointOnWall(wall, s0, 'left'),
    pointOnWall(wall, s1, 'left'),
    pointOnWall(wall, s1, 'right'),
    pointOnWall(wall, s0, 'right'),
  ] as const;
  const { ctx } = rc;
  ctx.beginPath();
  addPolygon(ctx, rc, quad);
  ctx.fillStyle = PLAN_COLORS.accentFill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
  drawOpeningSymbol(rc, wall, opening, quad, 0.75);
}
