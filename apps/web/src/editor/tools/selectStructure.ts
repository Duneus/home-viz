import { pointOnWall, type Vec2 } from '@hvm/domain';
import { drawHandleDot, PLAN_COLORS } from '../../plan2d/draw';
import { HIT_TOLERANCE_PX, type Hit, openingEnds } from '../../plan2d/hit';
import { drawLabel, labelBeside, lengthText } from '../../plan2d/layers/structureDraw';
import type { RenderContext } from '../../plan2d/types';
import { beginOpeningDrag } from '../gestures/openingDrag';
import type { GestureController, GesturePointer } from '../gestures/types';
import { beginWallDrag } from '../gestures/wallDrag';
import type { PointerInput, SelectDelegate, ToolContext } from './types';

/** Screen distance after which a press on a selected object becomes a drag (same as the Select dispatcher). */
const DRAG_START_PX = 3;
/** Length labels are drawn for selections up to this many walls; a bigger selection would just be noise. */
const MAX_LABELLED_WALLS = 12;

interface Pending {
  hit: Hit;
  screen: Vec2;
  world: Vec2;
}

let pending: Pending | null = null;
let controller: GestureController | null = null;

const pointerOf = (i: PointerInput): GesturePointer => ({
  world: i.world,
  toleranceCm: HIT_TOLERANCE_PX * i.cmPerScreenPx,
  alt: i.alt,
  shift: i.shift,
  sourceView: '2d',
});

function startDrag(hit: Hit, i: PointerInput, c: ToolContext): GestureController | null {
  const { selection } = c.store.getState();
  const start = { ...pointerOf(i), world: pending?.world ?? i.world };
  switch (hit.kind) {
    case 'wall-endpoint':
      return beginWallDrag(c.store, { kind: 'endpoint', ref: hit.ref }, start);
    case 'wall': {
      const selected = selection.kind === 'structure' ? selection.wallIds : [];
      const wallIds = selected.includes(hit.wallId) ? selected : [hit.wallId];
      return beginWallDrag(c.store, { kind: 'body', wallIds }, start);
    }
    case 'opening':
      return beginOpeningDrag(c.store, hit.openingId, hit.part, start);
    default:
      return null;
  }
}

function endDrag(): void {
  pending = null;
  controller = null;
}

/**
 * Select behaviour in Plan setup (A§7.5): the dispatcher in `select.ts` selects on press and runs the marquee; this
 * delegate turns a drag that starts on a wall, an endpoint handle or an opening (end handle or body) into the
 * wallDrag/openingDrag gesture. Delete, arrows and X are actions (`actions/structure.ts`).
 */
export const selectStructure: SelectDelegate = {
  cursor: (s) => {
    switch (s.hover?.kind) {
      case 'wall-endpoint':
        return 'crosshair';
      case 'opening':
        return s.hover.part === 'body' ? 'grab' : 'ew-resize';
      case 'wall':
        return 'move';
      default:
        return 'default';
    }
  },
  hint: (s) => {
    if (s.gesture?.kind === 'wall-endpoint') return 'Release to place the end. Alt: only this end. Esc cancels.';
    if (s.selection.kind === 'structure' && s.selection.wallIds.length > 0) {
      return 'Drag the wall or a round handle. Alt on a handle detaches the end.';
    }
    if (s.selection.kind === 'structure' && s.selection.openingIds.length > 0) {
      return 'Drag to slide it, an end handle to resize. X flips the swing.';
    }
    return '';
  },

  onPointerDown(i, c) {
    if (i.button !== 0) return;
    endDrag();
    const hit = c.hitTest(i.world);
    if (hit) pending = { hit, screen: i.screen, world: i.world };
  },

  onPointerMove(i, c) {
    if (controller) {
      controller.move(pointerOf(i));
      return;
    }
    if (!pending || c.store.getState().gesture) return;
    if (Math.hypot(i.screen.x - pending.screen.x, i.screen.y - pending.screen.y) < DRAG_START_PX) return;
    controller = startDrag(pending.hit, i, c);
    controller?.move(pointerOf(i));
  },

  onPointerUp() {
    const active = controller;
    endDrag();
    active?.commit();
  },

  cancel() {
    const had = controller !== null;
    controller?.cancel();
    endDrag();
    return had;
  },

  deactivate() {
    controller?.cancel();
    endDrag();
  },
};

/**
 * Draws what belongs to the selection (called by layers/handles.ts): round handles at wall ends and opening ends, at
 * the positions `hitTest` uses, plus the length of the selected walls and the width of the selected openings.
 */
export function drawStructureHandles(rc: RenderContext): void {
  const { input, ctx } = rc;
  const { selection, doc, hover } = input;
  if (selection.kind !== 'structure') return;
  drawSnapTarget(rc);

  const hovered = (ref: { wallId: string; end: 'a' | 'b' }) =>
    hover?.kind === 'wall-endpoint' && hover.ref.wallId === ref.wallId && hover.ref.end === ref.end;

  for (const id of selection.wallIds) {
    const wall = doc.walls[id];
    if (!wall) continue;
    drawHandleDot(rc, wall.a, hovered({ wallId: id, end: 'a' }));
    drawHandleDot(rc, wall.b, hovered({ wallId: id, end: 'b' }));
  }
  if (selection.wallIds.length <= MAX_LABELLED_WALLS) {
    for (const id of selection.wallIds) {
      const wall = doc.walls[id];
      if (!wall) continue;
      const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
      const gap = (wall.thicknessCm / 2) * rc.vp.pxPerCm + 14;
      const at = labelBeside(rc, wall.a, wall.b, gap);
      drawLabel(ctx, lengthText(length), at.x, at.y, true);
    }
  }

  for (const id of selection.openingIds) {
    const opening = doc.openings[id];
    const wall = opening && doc.walls[opening.wallId];
    if (!opening || !wall) continue;
    const ends = openingEnds(wall, opening);
    const dragged = (part: 'start' | 'end') =>
      hover?.kind === 'opening' && hover.openingId === id && hover.part === part;
    drawHandleDot(rc, ends.start, dragged('start'));
    drawHandleDot(rc, ends.end, dragged('end'));
    const gap = (wall.thicknessCm / 2) * rc.vp.pxPerCm + 14;
    const at = labelBeside(rc, ends.start, ends.end, gap);
    drawLabel(ctx, lengthText(opening.widthCm), at.x, at.y, true);
  }
}

/** While a wall end is dragged, ring the wall end or mark the centre-line point it is about to join. */
function drawSnapTarget(rc: RenderContext): void {
  const snap = rc.input.gestureMeta?.snap;
  if (!snap || !('kind' in snap) || snap.kind === 'angle') return;
  const { doc } = rc.input;
  const wall = doc.walls[snap.kind === 'endpoint' ? snap.ref.wallId : snap.wallId];
  if (!wall) return;
  const at = snap.kind === 'endpoint' ? (snap.ref.end === 'a' ? wall.a : wall.b) : pointOnWall(wall, snap.sCm);
  const p = rc.vp.worldToScreen(at);
  const { ctx } = rc;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.beginPath();
  if (snap.kind === 'endpoint') ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
  else {
    ctx.moveTo(p.x, p.y - 8);
    ctx.lineTo(p.x + 8, p.y);
    ctx.lineTo(p.x, p.y + 8);
    ctx.lineTo(p.x - 8, p.y);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
}
