import { doorSwing, type Opening, type Vec2, type Wall } from '@hvm/domain';
import type { Ctx2D, Layer, RenderContext } from '../types';
import { STRUCTURE_COLORS, strokeLine } from './structureDraw';

/** The four corners of an opening cut: left(s0), left(s1), right(s1), right(s0) (A§4.4). */
export type CutQuad = readonly [Vec2, Vec2, Vec2, Vec2];

const midpoint = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function drawDoorLeaf(ctx: Ctx2D, rc: RenderContext, wall: Wall, opening: Opening): void {
  const swing = doorSwing(rc.input.geometry, wall, opening);
  const tip: Vec2 = {
    x: swing.hinge.x + swing.openDir.x * swing.radiusCm,
    y: swing.hinge.y + swing.openDir.y * swing.radiusCm,
  };
  ctx.lineWidth = 2;
  ctx.beginPath();
  strokeLine(ctx, rc, swing.hinge, tip);
  ctx.stroke();

  ctx.lineWidth = 1;
  ctx.strokeStyle = STRUCTURE_COLORS.symbolSoft;
  ctx.beginPath();
  swing.sector.slice(1).forEach((p, i) => {
    const s = rc.vp.worldToScreen(p);
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.stroke();
}

/**
 * One opening as the plan symbol of R-26: jamb lines across the wall at both ends of the gap, plus
 * - door: the leaf (open at 90 degrees) and the swing arc;
 * - window: the two faces and the centre line (a thin frame);
 * - passage: nothing else, the gap only (no leaf, no arc).
 * `alpha` fades the symbol (the placement preview).
 */
export function drawOpeningSymbol(rc: RenderContext, wall: Wall, opening: Opening, quad: CutQuad, alpha = 1): void {
  const { ctx } = rc;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = STRUCTURE_COLORS.symbol;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([]);

  ctx.beginPath();
  strokeLine(ctx, rc, quad[0], quad[3]);
  strokeLine(ctx, rc, quad[1], quad[2]);
  ctx.stroke();

  if (opening.type === 'window') {
    ctx.beginPath();
    strokeLine(ctx, rc, quad[0], quad[1]);
    strokeLine(ctx, rc, quad[3], quad[2]);
    strokeLine(ctx, rc, midpoint(quad[0], quad[3]), midpoint(quad[1], quad[2]));
    ctx.stroke();
  } else if (opening.type === 'door') {
    drawDoorLeaf(ctx, rc, wall, opening);
  }
  ctx.restore();
}

/** Confirmed doors, windows and passages. Suggested openings are drawn by `suggestedOpeningsLayer`. */
export const openingsLayer: Layer = {
  id: 'openings',
  target: 'scene',
  draw(rc) {
    const { input } = rc;
    for (const opening of Object.values(input.doc.openings)) {
      if (opening.status !== 'confirmed') continue;
      const wall = input.doc.walls[opening.wallId];
      const cut = input.geometry.solids[opening.wallId]?.cuts.find((c) => c.openingId === opening.id);
      if (wall && cut) drawOpeningSymbol(rc, wall, opening, cut.quad);
    }
  },
};
