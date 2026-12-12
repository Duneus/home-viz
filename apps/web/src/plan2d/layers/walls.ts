import type { Layer } from '../types';
import { addPolygon, STRUCTURE_COLORS } from './structureDraw';

/**
 * Wall fills from the shared wall geometry (R-26): every wall's pieces (the outline minus confirmed openings) go into
 * ONE path, so joined walls leave no hairline seams. Walls the geometry skipped (shorter than 1 cm) have no solid and
 * are not drawn.
 */
export const wallsLayer: Layer = {
  id: 'walls',
  target: 'scene',
  draw(rc) {
    const { ctx, input } = rc;
    ctx.beginPath();
    let any = false;
    for (const id of Object.keys(input.doc.walls)) {
      const solid = input.geometry.solids[id];
      if (!solid || solid.degenerate) continue;
      for (const piece of solid.pieces) {
        addPolygon(ctx, rc, piece);
        any = true;
      }
    }
    if (!any) return;
    ctx.fillStyle = STRUCTURE_COLORS.wall;
    ctx.fill('nonzero');
  },
};
