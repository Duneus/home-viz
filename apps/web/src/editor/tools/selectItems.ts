import type { Id } from '@hvm/domain';
import { drawHandleDot, PLAN_COLORS } from '../../plan2d/draw';
import { itemRotateHandle, layoutPlacements } from '../../plan2d/hit';
import type { RenderContext } from '../../plan2d/types';
import { snapTolerance } from '../gestures/arrange';
import { beginItemDrag, type ItemDragController } from '../gestures/itemDrag';
import { beginItemRotate } from '../gestures/itemRotate';
import type { GestureController, GesturePointer } from '../gestures/types';
import type { PointerInput, SelectDelegate, ToolContext } from './types';

/** Screen distance after which a press on an item or handle becomes a drag. */
const DRAG_START_PX = 3;

type Press =
  | {
      kind: 'move';
      screen: { x: number; y: number };
      world: { x: number; y: number };
      ids: Id[];
      blockedByLock: boolean;
    }
  | { kind: 'rotate'; screen: { x: number; y: number }; ids: Id[]; world: { x: number; y: number } };

let press: Press | null = null;
let active: { controller: GestureController; drag: ItemDragController | null } | null = null;

const gesturePointer = (i: PointerInput): GesturePointer => ({
  world: i.world,
  toleranceCm: snapTolerance(i.cmPerScreenPx),
  alt: i.alt,
  shift: i.shift,
  sourceView: i.view,
});

function reset(): void {
  press = null;
  active = null;
}

function notifyLocked(c: ToolContext): void {
  const text = 'This item is locked. Press L to unlock it.';
  if (!c.store.getState().toasts.some((t) => t.text === text)) c.store.getState().pushToast({ kind: 'info', text });
}

/**
 * Select behaviour in Furnish (WP-30): the dispatcher in `select.ts` has already selected what was pressed; this
 * starts the gestures. A press on an item (or on the selected group) moves it, a press on the rotation handle
 * rotates it, R / Shift+R during a move turn it by a quarter (A§7.3). Snapping, collisions and clearances live in
 * `itemDrag` (WP-40); the pointer's `toleranceCm` is the R-42 snap tolerance.
 */
export const selectItems: SelectDelegate = {
  cursor(s) {
    const g = s.gesture;
    if (g?.kind === 'item-drag') return 'grabbing';
    if (g?.kind === 'item-rotate') return 'grabbing';
    if (s.hover?.kind === 'item-rotate') return 'grab';
    if (s.hover?.kind === 'item') return s.doc.placements[s.hover.placementId]?.locked ? 'not-allowed' : 'move';
    return 'default';
  },

  hint(s) {
    if (s.selection.kind !== 'items') return '';
    return s.selection.placementIds.length === 1
      ? 'Drag to move. R rotates, Delete removes.'
      : 'Drag to move the group. R rotates it.';
  },

  onPointerDown(i, c) {
    reset();
    const s = c.store.getState();
    const hit = c.hitTest(i.world);
    if (s.selection.kind !== 'items' || !hit) return;
    if (hit.kind === 'item-rotate') {
      press = { kind: 'rotate', screen: i.screen, world: i.world, ids: [hit.placementId] };
      return;
    }
    if (hit.kind !== 'item' || !s.selection.placementIds.includes(hit.placementId)) return;
    const anyMovable = s.selection.placementIds.some((id) => s.doc.placements[id]?.locked === false);
    press = {
      kind: 'move',
      screen: i.screen,
      world: i.world,
      ids: s.selection.placementIds,
      blockedByLock: !anyMovable,
    };
  },

  onPointerMove(i, c) {
    const p = press;
    if (!p) return;
    const store = c.store;
    if (!active) {
      if (Math.hypot(i.screen.x - p.screen.x, i.screen.y - p.screen.y) < DRAG_START_PX) return;
      if (store.getState().gesture) return;
      if (p.kind === 'move') {
        if (p.blockedByLock) {
          notifyLocked(c);
          press = null;
          return;
        }
        const drag = beginItemDrag(store, p.ids, p.world, gesturePointer(i));
        active = { controller: drag, drag };
      } else {
        active = { controller: beginItemRotate(store, p.ids, { ...gesturePointer(i), world: p.world }), drag: null };
      }
    }
    active.controller.move(gesturePointer(i));
  },

  onPointerUp() {
    active?.controller.commit();
    reset();
  },

  onKeyDown(e, c) {
    if (!active?.drag || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'r') return false;
    if (!c.store.getState().gesture) return false;
    active.drag.rotate(e.shiftKey ? -90 : 90);
    return true;
  },

  cancel() {
    const had = active !== null;
    active?.controller.cancel();
    reset();
    return had;
  },

  deactivate() {
    active?.controller.cancel();
    reset();
  },
};

/** Draws the rotation handle of the one selected, unlocked item (called by layers/handles.ts); `hitTest` finds it at the same spot. */
export function drawItemHandles(rc: RenderContext): void {
  const { input, ctx, vp } = rc;
  const { selection } = input;
  if (selection.kind !== 'items' || selection.placementIds.length !== 1) return;
  const p = layoutPlacements(input).find((q) => q.id === selection.placementIds[0]);
  if (!p || p.locked) return;
  const handle = itemRotateHandle(p, vp.cmPerScreenPx());
  const back = vp.worldToScreen({
    x: p.xCm + (Math.sin((p.rotationDeg * Math.PI) / 180) * p.depthCm) / 2,
    y: p.yCm - (Math.cos((p.rotationDeg * Math.PI) / 180) * p.depthCm) / 2,
  });
  const h = vp.worldToScreen(handle);
  ctx.beginPath();
  ctx.moveTo(back.x, back.y);
  ctx.lineTo(h.x, h.y);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
  drawHandleDot(rc, handle, input.hover?.kind === 'item-rotate' || input.gestureMeta !== null);
}
