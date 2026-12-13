import { drawItemGlyph } from '../glyphs';
import { layoutPlacements } from '../hit';
import type { Layer } from '../types';

/**
 * Item glyphs (top-down projection of buildParts), in draw order. Items of the shown layout only; faded in Plan
 * setup (R-27), red outline when a warning applies (R-50). Drag and rotate previews arrive through `input.doc`.
 */
export const itemsLayer: Layer = {
  id: 'items',
  target: 'scene',
  draw(rc) {
    const { input, ctx, vp } = rc;
    const dimmed = input.step === 'setup';
    for (const p of layoutPlacements(input)) {
      const warned = (input.warnings.get(p.id)?.length ?? 0) > 0;
      // Exports may leave the names out (R-63); the numbered legend is drawn by exportDecor.
      const label = input.decor ? input.decor.labels : true;
      const missing = p.kind === 'model' && (!p.modelAssetId || (input.missingModels?.has(p.modelAssetId) ?? false));
      drawItemGlyph(ctx, p, vp.worldToScreen({ x: p.xCm, y: p.yCm }), vp.pxPerCm, { dimmed, warned, label, missing });
    }
  },
};
