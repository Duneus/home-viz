import type { Layer } from '../types';
import { addPolygon, STRUCTURE_COLORS } from './structureDraw';

/**
 * Suggested openings (R-21): a dashed amber outline over the still solid wall. They are not holes, so they are never
 * drawn into an export (`decor` is set only for exports).
 */
export const suggestedOpeningsLayer: Layer = {
  id: 'suggestedOpenings',
  target: 'scene',
  draw(rc) {
    const { ctx, input } = rc;
    if (input.decor) return;
    for (const opening of Object.values(input.doc.openings)) {
      if (opening.status !== 'suggested') continue;
      const cut = input.geometry.solids[opening.wallId]?.cuts.find((c) => c.openingId === opening.id);
      if (!cut) continue;
      ctx.beginPath();
      addPolygon(ctx, rc, cut.quad);
      ctx.fillStyle = STRUCTURE_COLORS.suggestedFill;
      ctx.fill();
      ctx.setLineDash([5, 3]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = STRUCTURE_COLORS.suggested;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  },
};
