import type { Vec2 } from '@hvm/domain';
import { HANDLE_RADIUS_PX } from './hit';
import type { Ctx2D, RenderContext } from './types';

/** Colours shared by the plan layers (the app accent for selection, red for problems). */
export const PLAN_COLORS = {
  accent: '#1d6fa5',
  accentFill: 'rgb(29 111 165 / 14%)',
  hover: 'rgb(29 111 165 / 55%)',
  handleFill: '#ffffff',
  danger: '#c0392b',
  marqueeFill: 'rgb(29 111 165 / 10%)',
} as const;

/** Traces a closed polygon given in world cm as a screen-space path (no stroke or fill). */
export function pathWorldPolygon(ctx: Ctx2D, rc: Pick<RenderContext, 'vp'>, poly: readonly Vec2[]): void {
  ctx.beginPath();
  poly.forEach((p, i) => {
    const s = rc.vp.worldToScreen(p);
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
}

/** A selection handle: a white dot with an accent ring, constant on-screen size. */
export function drawHandleDot(rc: RenderContext, world: Vec2, highlighted = false): void {
  const { ctx } = rc;
  const s = rc.vp.worldToScreen(world);
  ctx.beginPath();
  ctx.arc(s.x, s.y, highlighted ? HANDLE_RADIUS_PX + 1 : HANDLE_RADIUS_PX, 0, Math.PI * 2);
  ctx.fillStyle = PLAN_COLORS.handleFill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
}
