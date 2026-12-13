import { aabbOfPoints, type Clearance, footprintCorners, measureClearances, type Placement } from '@hvm/domain';
import { PLAN_COLORS } from '../draw';
import type { Layer, PlanRenderInput } from '../types';
import { drawLabel } from './structureDraw';

/** The items an item gesture is moving: the selected, unlocked placements of the shown layout, in selection order. */
export function draggedItems(
  input: Pick<PlanRenderInput, 'doc' | 'layoutId' | 'selection' | 'gestureMeta'>,
): Placement[] {
  const { selection, gestureMeta, doc, layoutId } = input;
  if (!gestureMeta || selection.kind !== 'items') return [];
  return selection.placementIds
    .map((id) => doc.placements[id])
    .filter((p): p is Placement => !!p && !p.locked && p.layoutId === layoutId);
}

/** Whole centimetres, as R-51 asks. */
export const clearanceText = (distanceCm: number): string => `${Math.round(distanceCm)} cm`;

/** The one selected, unlocked item of the shown layout when nothing is being dragged (Furnish only); else null. */
function restingItem(input: PlanRenderInput): Placement | null {
  const { selection, doc, layoutId } = input;
  if (input.gestureMeta || input.decor || input.measuring || input.step !== 'furnish' || selection.kind !== 'items')
    return null;
  if (selection.placementIds.length !== 1) return null;
  const p = doc.placements[selection.placementIds[0] as string];
  return p && p.layoutId === layoutId ? p : null;
}

const sizeText = (w: number, d: number): string => `${Math.round(w * 10) / 10} × ${Math.round(d * 10) / 10} cm`;

/**
 * Drag feedback (R-51), drawn in the 2D view whichever view started the gesture: the W×D label above the dragged
 * item(s) and a line with a distance label from the middle of each side to the nearest wall face within 500 cm. A
 * single selected item at rest shows the same lines and labels, so its clearances can be read without dragging.
 */
export const dragLabelsLayer: Layer = {
  id: 'dragLabels',
  target: 'scene',
  draw(rc) {
    const { ctx, vp, input } = rc;
    const meta = input.gestureMeta;
    const resting = restingItem(input);
    const items = resting ? [resting] : draggedItems(input);
    if ((!meta && !resting) || items.length === 0) return;
    const clearances: readonly Clearance[] = meta
      ? meta.clearances
      : resting
        ? measureClearances(resting, resting, input.geometry.faces)
        : [];

    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = PLAN_COLORS.accent;
    for (const c of clearances) {
      const a = vp.worldToScreen(c.from);
      const b = vp.worldToScreen(c.to);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const c of clearances) {
      const a = vp.worldToScreen(c.from);
      const b = vp.worldToScreen(c.to);
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = PLAN_COLORS.accent;
      ctx.fill();
      drawLabel(ctx, clearanceText(c.distanceCm), (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    ctx.restore();

    const box = aabbOfPoints(items.flatMap((p) => footprintCorners(p, p)));
    const only = items.length === 1 ? items[0] : undefined;
    const text = only ? sizeText(only.widthCm, only.depthCm) : sizeText(box.max.x - box.min.x, box.max.y - box.min.y);
    const top = vp.worldToScreen({ x: (box.min.x + box.max.x) / 2, y: box.min.y });
    drawLabel(ctx, text, top.x, top.y - 16, true);
  },
};
