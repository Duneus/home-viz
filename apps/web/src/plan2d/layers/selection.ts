import type { Vec2 } from '@hvm/domain';
import { PLAN_COLORS, pathWorldPolygon } from '../draw';
import { placementCorners } from '../hit';
import type { Layer, RenderContext } from '../types';

function outlineOf(rc: RenderContext, kind: 'wall' | 'opening' | 'item', id: string): Vec2[] | null {
  const { input } = rc;
  switch (kind) {
    case 'wall':
      return input.geometry.solids[id]?.outline ?? null;
    case 'opening': {
      const o = input.doc.openings[id];
      const cut = o && input.geometry.solids[o.wallId]?.cuts.find((c) => c.openingId === id);
      return cut ? cut.quad : null;
    }
    case 'item': {
      const p = input.doc.placements[id];
      return p ? placementCorners(p) : null;
    }
  }
}

function strokeOutline(rc: RenderContext, poly: Vec2[], style: { stroke: string; width: number; fill?: string }) {
  const { ctx } = rc;
  pathWorldPolygon(ctx, rc, poly);
  if (style.fill) {
    ctx.fillStyle = style.fill;
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  ctx.lineWidth = style.width;
  ctx.strokeStyle = style.stroke;
  ctx.stroke();
}

/** Selection outlines (framework): selected walls, openings and items get an accent outline, the hover a lighter one. */
export const selectionLayer: Layer = {
  id: 'selection',
  target: 'scene',
  draw(rc) {
    const { input } = rc;
    const { selection, hover } = input;

    const selected = new Set<string>();
    const drawSelected = (kind: 'wall' | 'opening' | 'item', ids: readonly string[]) => {
      for (const id of ids) {
        selected.add(`${kind}:${id}`);
        const poly = outlineOf(rc, kind, id);
        if (poly) strokeOutline(rc, poly, { stroke: PLAN_COLORS.accent, width: 2, fill: PLAN_COLORS.accentFill });
      }
    };
    if (selection.kind === 'structure') {
      drawSelected('wall', selection.wallIds);
      drawSelected('opening', selection.openingIds);
    } else if (selection.kind === 'items') {
      drawSelected('item', selection.placementIds);
    }

    const hovered =
      hover?.kind === 'wall'
        ? ({ kind: 'wall', id: hover.wallId } as const)
        : hover?.kind === 'opening'
          ? ({ kind: 'opening', id: hover.openingId } as const)
          : hover?.kind === 'item'
            ? ({ kind: 'item', id: hover.placementId } as const)
            : null;
    if (hovered && !selected.has(`${hovered.kind}:${hovered.id}`)) {
      const poly = outlineOf(rc, hovered.kind, hovered.id);
      if (poly) strokeOutline(rc, poly, { stroke: PLAN_COLORS.hover, width: 1.5 });
    }
  },
};
