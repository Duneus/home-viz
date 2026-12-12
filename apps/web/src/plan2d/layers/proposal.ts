import type { Vec2 } from '@hvm/domain';
import { isLowConfidence, isProposalVisible } from '../../detection/proposal';
import { PLAN_COLORS } from '../draw';
import type { Layer, RenderContext } from '../types';
import { addPolygon, drawLabel, STRUCTURE_COLORS } from './structureDraw';

export const PROPOSAL_COLORS = {
  wall: 'rgb(54 148 214 / 52%)',
  wallLine: '#1d6fa5',
  low: 'rgb(244 150 36 / 46%)',
  lowLine: '#d9730d',
  dangling: '#d62d20',
} as const;

const DANGLING_RADIUS_PX = 5;

function drawDanglingDot(rc: RenderContext, at: Vec2): void {
  const { ctx } = rc;
  const s = rc.vp.worldToScreen(at);
  ctx.beginPath();
  ctx.arc(s.x, s.y, DANGLING_RADIUS_PX, 0, Math.PI * 2);
  ctx.fillStyle = PROPOSAL_COLORS.dangling;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

/**
 * Detection proposal (R-17), from the geometry computed once when the result arrived: blue walls, low-confidence
 * walls orange and dashed, loose ends as red dots, suggested openings as dashed amber outlines. A failed run draws
 * nothing until "Show anyway". Never part of an export.
 */
export const proposalLayer: Layer = {
  id: 'proposal',
  target: 'scene',
  draw(rc) {
    const { ctx, input } = rc;
    const proposal = input.proposal;
    if (!proposal || input.decor || !isProposalVisible(proposal)) return;
    const { geometry, result } = proposal;
    const hovered = input.hover?.kind === 'proposal-wall' ? input.hover.tempId : null;

    for (const low of [false, true]) {
      ctx.beginPath();
      let any = false;
      for (const w of result.walls) {
        if (isLowConfidence(w.confidence) !== low) continue;
        const solid = geometry.solids[w.tempId];
        if (!solid || solid.degenerate) continue;
        for (const piece of solid.pieces) {
          addPolygon(ctx, rc, piece);
          any = true;
        }
      }
      if (!any) continue;
      ctx.fillStyle = low ? PROPOSAL_COLORS.low : PROPOSAL_COLORS.wall;
      ctx.fill('nonzero');
      ctx.lineWidth = low ? 2 : 1.5;
      ctx.strokeStyle = low ? PROPOSAL_COLORS.lowLine : PROPOSAL_COLORS.wallLine;
      ctx.setLineDash(low ? [6, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const o of result.openings) {
      const cut = geometry.solids[o.wallTempId]?.cuts.find((c) => c.openingId === o.tempId);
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

    for (const w of result.walls) {
      if (w.danglingA) drawDanglingDot(rc, w.a);
      if (w.danglingB) drawDanglingDot(rc, w.b);
    }

    const under = hovered === null ? undefined : result.walls.find((w) => w.tempId === hovered);
    if (under) {
      const solid = geometry.solids[under.tempId];
      if (solid && !solid.degenerate) {
        ctx.beginPath();
        for (const piece of solid.pieces) addPolygon(ctx, rc, piece);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = PLAN_COLORS.accent;
        ctx.stroke();
      }
      const mid = rc.vp.worldToScreen({ x: (under.a.x + under.b.x) / 2, y: (under.a.y + under.b.y) / 2 });
      const length = Math.hypot(under.b.x - under.a.x, under.b.y - under.a.y);
      const text = `${Math.round(length)} cm long, ${Math.round(under.thicknessCm)} cm thick, ${Math.round(under.confidence * 100)}% sure`;
      drawLabel(ctx, text, mid.x, mid.y - 18, isLowConfidence(under.confidence));
    }
  },
};
