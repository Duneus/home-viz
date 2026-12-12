import { type ItemSnapResult, itemEdgeFrame, type Vec2 } from '@hvm/domain';
import type { Layer, RenderContext } from '../types';
import { draggedItems } from './dragLabels';

/** The colour of "this edge is snapped" (R-42). */
export const SNAP_COLOR = '#12a150';

const isItemSnap = (snap: unknown): snap is ItemSnapResult =>
  typeof snap === 'object' && snap !== null && 'snapped' in snap;

function line(rc: RenderContext, a: Vec2, b: Vec2, width: number, color: string): void {
  const { ctx, vp } = rc;
  const p = vp.worldToScreen(a);
  const q = vp.worldToScreen(b);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(q.x, q.y);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/**
 * Highlights the snapped edge of the dragged item (R-42) and, for a wall, the stretch of wall face it lies against.
 * The snap follows the first dragged item (`itemDrag`), whose pose is `snap.pose`.
 */
export const snapHighlightLayer: Layer = {
  id: 'snapHighlight',
  target: 'scene',
  draw(rc) {
    const { input } = rc;
    const snap = input.gestureMeta?.snap;
    if (!isItemSnap(snap) || snap.snapped.length === 0) return;
    const lead = draggedItems(input)[0];
    if (!lead) return;
    for (const { edge, target } of snap.snapped) {
      const frame = itemEdgeFrame(lead, snap.pose, edge);
      const a = {
        x: frame.mid.x - frame.dir.x * frame.halfLengthCm,
        y: frame.mid.y - frame.dir.y * frame.halfLengthCm,
      };
      const b = {
        x: frame.mid.x + frame.dir.x * frame.halfLengthCm,
        y: frame.mid.y + frame.dir.y * frame.halfLengthCm,
      };
      if (target.kind === 'wall') {
        // The part of the face the edge actually lies along.
        const { p, q } = target.face;
        const along = { x: q.x - p.x, y: q.y - p.y };
        const length = Math.hypot(along.x, along.y) || 1;
        const u = { x: along.x / length, y: along.y / length };
        const s0 = (a.x - p.x) * u.x + (a.y - p.y) * u.y;
        const s1 = (b.x - p.x) * u.x + (b.y - p.y) * u.y;
        const lo = Math.max(0, Math.min(s0, s1));
        const hi = Math.min(length, Math.max(s0, s1));
        if (hi > lo) {
          line(
            rc,
            { x: p.x + u.x * lo, y: p.y + u.y * lo },
            { x: p.x + u.x * hi, y: p.y + u.y * hi },
            5,
            'rgb(18 161 80 / 45%)',
          );
        }
      }
      line(rc, a, b, 4, 'rgb(255 255 255 / 85%)');
      line(rc, a, b, 2.5, SNAP_COLOR);
    }
  },
};
