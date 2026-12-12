import type { Vec2 } from '@hvm/domain';
import { HIT_TOLERANCE_PX, type Hit, marqueeSelection } from '../../plan2d/hit';
import { selectPlanInput } from '../../plan2d/planInput';
import type { AppState, AppStoreApi, Selection } from '../../store/store';
import { beginMarquee } from '../gestures/marquee';
import type { GestureController, GesturePointer } from '../gestures/types';
import { selectItems } from './selectItems';
import { selectStructure } from './selectStructure';
import type { PointerInput, SelectDelegate, Tool, ToolContext } from './types';

/** Screen distance after which a press becomes a drag (marquee, or the delegate's gesture). */
export const DRAG_THRESHOLD_PX = 3;

const NONE: Selection = { kind: 'none' };

/** The object a hit selects. Handles select nothing new: they belong to the selection already. */
function selectableOf(hit: Hit | null): Selection {
  switch (hit?.kind) {
    case 'wall':
      return { kind: 'structure', wallIds: [hit.wallId], openingIds: [] };
    case 'opening':
      return { kind: 'structure', wallIds: [], openingIds: [hit.openingId] };
    case 'item':
      return { kind: 'items', placementIds: [hit.placementId] };
    default:
      return NONE;
  }
}

function isSelected(selection: Selection, target: Selection): boolean {
  if (selection.kind === 'structure' && target.kind === 'structure') {
    return (
      target.wallIds.every((id) => selection.wallIds.includes(id)) &&
      target.openingIds.every((id) => selection.openingIds.includes(id))
    );
  }
  if (selection.kind === 'items' && target.kind === 'items') {
    return target.placementIds.every((id) => selection.placementIds.includes(id));
  }
  return false;
}

const without = (ids: readonly string[], drop: readonly string[]) => ids.filter((id) => !drop.includes(id));
const withAll = (ids: readonly string[], add: readonly string[]) => [...ids, ...add.filter((id) => !ids.includes(id))];

/** Shift-click: adds `target` to `selection`, or removes it when it is already selected. */
export function toggleSelection(selection: Selection, target: Selection): Selection {
  if (target.kind === 'none') return selection;
  const present = isSelected(selection, target);
  if (target.kind === 'structure') {
    const base = selection.kind === 'structure' ? selection : { wallIds: [], openingIds: [] };
    const next = present
      ? { wallIds: without(base.wallIds, target.wallIds), openingIds: without(base.openingIds, target.openingIds) }
      : { wallIds: withAll(base.wallIds, target.wallIds), openingIds: withAll(base.openingIds, target.openingIds) };
    return next.wallIds.length + next.openingIds.length === 0 ? NONE : { kind: 'structure', ...next };
  }
  const base = selection.kind === 'items' ? selection.placementIds : [];
  const next = present ? without(base, target.placementIds) : withAll(base, target.placementIds);
  return next.length === 0 ? NONE : { kind: 'items', placementIds: next };
}

/** Marquee result merged with the existing selection (Shift held at the start). */
function mergeSelection(existing: Selection, found: Selection): Selection {
  if (found.kind === 'none') return existing;
  if (found.kind === 'structure' && existing.kind === 'structure') {
    return {
      kind: 'structure',
      wallIds: withAll(existing.wallIds, found.wallIds),
      openingIds: withAll(existing.openingIds, found.openingIds),
    };
  }
  if (found.kind === 'items' && existing.kind === 'items') {
    return { kind: 'items', placementIds: withAll(existing.placementIds, found.placementIds) };
  }
  return found;
}

interface Press {
  screen: Vec2;
  world: Vec2;
  dragging: boolean;
  /** Pressing one of several selected objects keeps the group for a drag but narrows to it on a plain click. */
  narrowTo: Selection | null;
  /** Pressed on nothing: a drag draws a marquee. */
  onEmpty: boolean;
  additive: boolean;
  baseSelection: Selection;
  marquee: GestureController | null;
}

let press: Press | null = null;

const delegateFor = (s: AppState): SelectDelegate => (s.view.step === 'setup' ? selectStructure : selectItems);

const gesturePointer = (i: PointerInput): GesturePointer => ({
  world: i.world,
  toleranceCm: HIT_TOLERANCE_PX * i.cmPerScreenPx,
  alt: i.alt,
  shift: i.shift,
  sourceView: '2d',
});

function cancelPress(): boolean {
  const had = press?.marquee != null;
  press?.marquee?.cancel();
  press = null;
  return had;
}

function startMarquee(store: AppStoreApi, p: Press, i: PointerInput): GestureController {
  const filter = (a: Vec2, b: Vec2): Selection => {
    const found = marqueeSelection(selectPlanInput(store.getState()), a, b);
    return p.additive ? mergeSelection(p.baseSelection, found) : found;
  };
  return beginMarquee(store, p.world, filter, gesturePointer(i));
}

/**
 * Select (V). Hit-tests and dispatches to the step's delegate: `selectStructure` (Plan setup) or `selectItems`
 * (Furnish) (A§7.5). The dispatcher owns what is common to both: selecting on press (Shift toggles), narrowing a
 * group on click, the marquee on empty space, and hover. After the selection is updated the event is forwarded to
 * the delegate, which starts its own gestures (drags, handles) from `hitTest`/the selection.
 */
export const selectTool: Tool = {
  id: 'select',
  cursor: (s) => delegateFor(s).cursor(s),
  hint: (s) =>
    delegateFor(s).hint(s) ||
    (s.view.step === 'setup'
      ? 'Click a wall or opening to select it. Drag to box-select, hold Space to pan.'
      : 'Click an item to select it. Drag to box-select, hold Space to pan.'),

  onPointerDown(i, c: ToolContext) {
    if (i.button !== 0) return;
    const s = c.store.getState();
    const hit = c.hitTest(i.world);
    const target = selectableOf(hit);
    press = {
      screen: i.screen,
      world: i.world,
      dragging: false,
      narrowTo: null,
      onEmpty: hit === null,
      additive: i.shift,
      baseSelection: s.selection,
      marquee: null,
    };
    if (hit === null) {
      if (!i.shift && s.selection.kind !== 'none') s.setSelection(NONE);
    } else if (target.kind !== 'none') {
      if (i.shift) s.setSelection(toggleSelection(s.selection, target));
      else if (!isSelected(s.selection, target)) s.setSelection(target);
      else if (s.selection.kind !== 'none' && selectionSize(s.selection) > 1) press.narrowTo = target;
    }
    delegateFor(c.store.getState()).onPointerDown?.(i, c);
  },

  onPointerMove(i, c) {
    const p = press;
    if (p && !p.dragging && Math.hypot(i.screen.x - p.screen.x, i.screen.y - p.screen.y) >= DRAG_THRESHOLD_PX) {
      p.dragging = true;
      p.narrowTo = null;
      if (p.onEmpty && !c.store.getState().gesture) p.marquee = startMarquee(c.store, p, i);
    }
    p?.marquee?.move(gesturePointer(i));
    delegateFor(c.store.getState()).onPointerMove?.(i, c);
  },

  onPointerUp(i, c) {
    const p = press;
    press = null;
    if (p?.marquee) p.marquee.commit();
    else if (p?.narrowTo && !c.store.getState().gesture) c.store.getState().setSelection(p.narrowTo);
    delegateFor(c.store.getState()).onPointerUp?.(i, c);
  },

  onHover(i, c) {
    c.store.getState().setHover(c.hitTest(i.world));
    delegateFor(c.store.getState()).onHover?.(i, c);
  },

  onDoubleClick(i, c) {
    delegateFor(c.store.getState()).onDoubleClick?.(i, c);
  },

  onKeyDown(e, c) {
    return delegateFor(c.store.getState()).onKeyDown?.(e, c) ?? false;
  },

  cancel(c) {
    const cancelledMarquee = cancelPress();
    return delegateFor(c.store.getState()).cancel?.(c) === true || cancelledMarquee;
  },

  deactivate(c) {
    cancelPress();
    c.store.getState().setHover(null);
    delegateFor(c.store.getState()).deactivate?.(c);
  },
};

function selectionSize(s: Selection): number {
  if (s.kind === 'structure') return s.wallIds.length + s.openingIds.length;
  return s.kind === 'items' ? s.placementIds.length : 0;
}
