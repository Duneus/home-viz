import { type Id, WORLD_EXTENT_CM } from '@hvm/domain';
import { snapTolerance } from '../../editor/gestures/arrange';
import { beginItemDrag, type ItemDragController } from '../../editor/gestures/itemDrag';
import type { GesturePointer } from '../../editor/gestures/types';
import { pushCapture } from '../../editor/keyboard/capture';
import { toggleSelection } from '../../editor/tools/select';
import { selectActivePlacements } from '../../store/selectors';
import type { AppStoreApi, Selection } from '../../store/store';
import { pickPlacementHit } from './picking';
import type { Ray3 } from './types';

/** Screen distance after which a press on an item becomes a drag (the same as the 2D select tool). */
export const DRAG_START_PX = 3;
/** Rays flatter than this never meet a horizontal plane in a useful place (the horizon). */
const MIN_RAY_DOWN = 1e-3;
/** The grab point may not be farther away than this (metres): a drag at the horizon would otherwise fly off. */
const MAX_PLANE_DISTANCE_M = 400;

export interface PointerLike {
  clientX: number;
  clientY: number;
  shiftKey: boolean;
  altKey: boolean;
}

/** What the controller needs from the 3D view; the React component supplies it, tests stub it. */
export interface FloorDragHost {
  /** The pick ray through a client point. */
  rayAt(clientX: number, clientY: number): Ray3;
  viewportHeightPx(): number;
  fovDeg(): number;
  /** Orbit controls must not fight with a drag on an item. */
  setOrbitEnabled(enabled: boolean): void;
  /** True when a wall stands between the camera and the point `distanceM` along the ray (picks never go through walls). */
  occluded(ray: Ray3, distanceM: number): boolean;
}

/** Where the ray meets the horizontal plane y = `yM`, as plan cm; null at the horizon, behind the camera or out of the world. */
export function planePointOfRay(ray: Ray3, yM: number): { x: number; y: number; distanceM: number } | null {
  const dy = ray.dir[1];
  const dist = Math.hypot(ray.dir[0], dy, ray.dir[2]);
  if (!(dist > 0) || Math.abs(dy) / dist < MIN_RAY_DOWN) return null;
  const t = (yM - ray.origin[1]) / dy;
  if (!(t > 0) || t * dist > MAX_PLANE_DISTANCE_M) return null;
  const x = (ray.origin[0] + ray.dir[0] * t) * 100;
  const y = (ray.origin[2] + ray.dir[2] * t) * 100;
  if (Math.abs(x) > WORLD_EXTENT_CM || Math.abs(y) > WORLD_EXTENT_CM) return null;
  return { x, y, distanceM: t * dist };
}

/** Plan cm covered by one screen pixel at `distanceM` from the camera (A§7.8). */
export const cmPerScreenPx3d = (distanceM: number, fovDeg: number, viewportHeightPx: number): number =>
  (2 * distanceM * Math.tan((fovDeg * Math.PI) / 360) * 100) / Math.max(1, viewportHeightPx);

interface Press {
  startX: number;
  startY: number;
  /** null: the press landed on empty space (orbit keeps it; a click clears the selection). */
  item: {
    ids: Id[];
    /** Plane of the grab: horizontal through the point of the item that was pressed, so that point stays under the cursor. */
    planeYM: number;
    grab: { x: number; y: number };
    narrowTo: Selection | null;
  } | null;
  moved: boolean;
  drag: ItemDragController | null;
  releaseKeys: (() => void) | null;
  /** Esc or an external cancel ended the gesture: the rest of this press does nothing. */
  dead: boolean;
}

export interface FloorDrag {
  /** Pointer down; true when the press took an item (the caller must keep the pointer for the drag). */
  pointerDown(e: PointerLike): boolean;
  pointerMove(e: PointerLike): void;
  pointerUp(e: PointerLike): void;
  /** Idle pointer over the canvas: the item under it, for the hover highlight and the cursor. */
  hover(e: PointerLike): { id: Id; locked: boolean } | null;
  /** Esc, lost pointer, unmount. */
  cancel(): void;
  /** The store dropped the gesture (Esc cascade, undo): forget the drag. */
  gestureEnded(): void;
}

const LOCKED_TEXT = 'This item is locked. Press L to unlock it.';

/**
 * Click and drag items on the floor of the 3D view (R-56, A§7.8). A press on an item selects it exactly like the 2D
 * select tool (Shift toggles; a plain click on a group narrows to the item) and, once the pointer moved a few pixels,
 * feeds the shared `itemDrag` gesture with plan points: the ray meets the horizontal plane through the point that was
 * pressed, the offset to the first meeting is the grab offset. Snapping, warnings and clearances are therefore those of
 * the 2D drag, and the 2D view shows its labels and highlight by itself (`sourceView: '3d'`). Orbit is off from the
 * press to the release. R / Shift+R turn the item during the drag.
 */
export function createFloorDrag(store: AppStoreApi, host: FloorDragHost): FloorDrag {
  let press: Press | null = null;

  const pickAt = (e: PointerLike): { id: Id; distanceM: number; ray: Ray3 } | null => {
    const s = store.getState();
    if (s.view.step !== 'furnish') return null;
    const ray = host.rayAt(e.clientX, e.clientY);
    const hit = pickPlacementHit(ray, selectActivePlacements(s));
    if (!hit || host.occluded(ray, hit.distanceM)) return null;
    return { ...hit, ray };
  };

  const pointerOf = (e: PointerLike, planeYM: number): GesturePointer | null => {
    const at = planePointOfRay(host.rayAt(e.clientX, e.clientY), planeYM);
    if (!at) return null;
    return {
      world: { x: at.x, y: at.y },
      toleranceCm: snapTolerance(cmPerScreenPx3d(at.distanceM, host.fovDeg(), host.viewportHeightPx())),
      alt: e.altKey,
      shift: e.shiftKey,
      sourceView: '3d',
    };
  };

  const finish = (): void => {
    press?.releaseKeys?.();
    if (press?.item) host.setOrbitEnabled(true);
    press = null;
  };

  const startDrag = (p: Press, e: PointerLike): void => {
    const item = p.item;
    if (!item) return;
    const s = store.getState();
    if (s.gesture) return;
    if (item.ids.every((id) => s.doc.placements[id]?.locked !== false)) {
      if (!s.toasts.some((t) => t.text === LOCKED_TEXT)) s.pushToast({ kind: 'info', text: LOCKED_TEXT });
      p.dead = true;
      return;
    }
    const pointer = pointerOf(e, item.planeYM);
    if (!pointer) return;
    const drag = beginItemDrag(store, item.ids, item.grab, pointer);
    p.drag = drag;
    p.releaseKeys = pushCapture((ev) => {
      if (ev.key.toLowerCase() !== 'r' || ev.metaKey || ev.ctrlKey || ev.altKey) return false;
      if (!ev.repeat) drag.rotate(ev.shiftKey ? -90 : 90);
      return true;
    });
  };

  return {
    pointerDown(e) {
      finish();
      const s = store.getState();
      const hit = pickAt(e);
      press = {
        startX: e.clientX,
        startY: e.clientY,
        item: null,
        moved: false,
        drag: null,
        releaseKeys: null,
        dead: false,
      };
      if (!hit) return false;

      const target: Selection = { kind: 'items', placementIds: [hit.id] };
      let narrowTo: Selection | null = null;
      if (e.shiftKey) s.setSelection(toggleSelection(s.selection, target));
      else if (s.selection.kind !== 'items' || !s.selection.placementIds.includes(hit.id)) s.setSelection(target);
      else if (s.selection.placementIds.length > 1) narrowTo = target;

      const after = store.getState().selection;
      if (after.kind !== 'items' || !after.placementIds.includes(hit.id)) {
        press = null; // a Shift-click that removed the item from the selection: nothing to drag
        return true;
      }
      const planeYM = hit.ray.origin[1] + hit.ray.dir[1] * hit.distanceM;
      const grab = planePointOfRay(hit.ray, planeYM) ?? {
        x: (hit.ray.origin[0] + hit.ray.dir[0] * hit.distanceM) * 100,
        y: (hit.ray.origin[2] + hit.ray.dir[2] * hit.distanceM) * 100,
      };
      press.item = { ids: after.placementIds, planeYM, grab: { x: grab.x, y: grab.y }, narrowTo };
      host.setOrbitEnabled(false);
      return true;
    },

    pointerMove(e) {
      const p = press;
      if (!p?.item || p.dead) return;
      if (!p.moved) {
        if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < DRAG_START_PX) return;
        p.moved = true;
        p.item.narrowTo = null;
        startDrag(p, e);
      }
      if (!p.drag) return;
      const pointer = pointerOf(e, p.item.planeYM);
      if (pointer) p.drag.move(pointer);
    },

    pointerUp(e) {
      const p = press;
      if (!p) return;
      if (p.drag && !p.dead) p.drag.commit();
      else if (p.item?.narrowTo && !p.moved) store.getState().setSelection(p.item.narrowTo);
      else if (!p.item && !p.moved && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < DRAG_START_PX) {
        // A click on empty space (or on a wall: R-56, items only) clears the selection; an orbit drag does not.
        const s = store.getState();
        if (!e.shiftKey && s.selection.kind !== 'none') s.setSelection({ kind: 'none' });
      }
      finish();
    },

    hover(e) {
      const hit = pickAt(e);
      if (!hit) return null;
      return { id: hit.id, locked: store.getState().doc.placements[hit.id]?.locked === true };
    },

    cancel() {
      if (press?.drag && store.getState().gesture) press.drag.cancel();
      finish();
    },

    gestureEnded() {
      if (!press?.drag) return;
      press.releaseKeys?.();
      press.releaseKeys = null;
      press.drag = null;
      press.dead = true;
    },
  };
}
