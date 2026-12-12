import type { Vec2 } from '@hvm/domain';
import type { Ctx2D, RenderContext } from '../types';

/** Colours of the structure layers (walls, openings, rubber bands). Selection colours stay in `draw.ts`. */
export const STRUCTURE_COLORS = {
  wall: 'rgb(33 37 43 / 86%)',
  symbol: '#2b2f36',
  symbolSoft: 'rgb(43 47 54 / 55%)',
  suggested: '#f0a020',
  suggestedFill: 'rgb(255 176 40 / 38%)',
  rubber: 'rgb(29 111 165 / 26%)',
  label: '#1b2127',
  labelBack: 'rgb(255 255 255 / 92%)',
} as const;

/** Signed area; the sign tells the winding. */
export function signedArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Vec2;
    const q = poly[(i + 1) % poly.length] as Vec2;
    sum += p.x * q.y - q.x * p.y;
  }
  return sum / 2;
}

/**
 * Adds a closed polygon (world cm) to the current path as a screen-space sub-path, always with the same winding, so
 * overlapping polygons of one fill never cancel each other under the non-zero rule.
 */
export function addPolygon(ctx: Ctx2D, rc: Pick<RenderContext, 'vp'>, poly: readonly Vec2[]): void {
  if (poly.length < 3) return;
  const ordered = signedArea(poly) < 0 ? [...poly].reverse() : poly;
  ordered.forEach((p, i) => {
    const s = rc.vp.worldToScreen(p);
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
}

/** Adds the segment a-b (world cm) to the current path. */
export function strokeLine(ctx: Ctx2D, rc: Pick<RenderContext, 'vp'>, a: Vec2, b: Vec2): void {
  const p = rc.vp.worldToScreen(a);
  const q = rc.vp.worldToScreen(b);
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(q.x, q.y);
}

/** A small text pill centred on a screen position: measurements on walls and rubber bands. */
export function drawLabel(ctx: Ctx2D, text: string, x: number, y: number, emphasis = false): void {
  ctx.save();
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 10;
  const h = 18;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 4);
  ctx.fillStyle = STRUCTURE_COLORS.labelBack;
  ctx.fill();
  ctx.lineWidth = emphasis ? 1.5 : 1;
  ctx.strokeStyle = emphasis ? '#1d6fa5' : 'rgb(0 0 0 / 22%)';
  ctx.stroke();
  ctx.fillStyle = STRUCTURE_COLORS.label;
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/** Screen position beside the middle of a world segment, `gapPx` away from it on the visual left (negative: right). */
export function labelBeside(rc: Pick<RenderContext, 'vp'>, a: Vec2, b: Vec2, gapPx: number): Vec2 {
  const p = rc.vp.worldToScreen(a);
  const q = rc.vp.worldToScreen(b);
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  // the visual left of a->b on a y-down screen is (dy, -dx)
  return { x: (p.x + q.x) / 2 + (dy / len) * gapPx, y: (p.y + q.y) / 2 - (dx / len) * gapPx };
}

/** "312 cm", or "10.50 m" from 10 m up. */
export function lengthText(cm: number): string {
  return cm >= 1000 ? `${(cm / 100).toFixed(2)} m` : `${Math.round(cm)} cm`;
}
