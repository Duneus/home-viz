import { snapMeasurePoint, type Vec2 } from '@hvm/domain';
import { PLAN_COLORS } from '../../plan2d/draw';
import { SNAP_COLOR } from '../../plan2d/layers/snapHighlight';
import type { RenderContext } from '../../plan2d/types';
import { globalStore } from '../../store/globalStore';
import { selectActivePlacements, selectGeometry } from '../../store/selectors';
import type { AppStoreApi } from '../../store/store';
import { constrainAngle } from './calibrate';
import type { PointerInput, Tool, ToolContext, ToolOverlayOf } from './types';

/** R-52 (M6): the measured points snap to wall corners and faces and to item corners and edges within this many px... */
export const MEASURE_SNAP_PX = 8;
/** ...but never from farther than this: zoomed out, 8 px are metres of plan and a reading must stay true to what was clicked. */
export const MEASURE_SNAP_MAX_CM = 5;

export const measureSnapToleranceCm = (cmPerScreenPx: number): number =>
  Math.min(MEASURE_SNAP_MAX_CM, MEASURE_SNAP_PX * cmPerScreenPx);

/** A drag longer than this (CSS px) ends the measurement on release, like a second click would. */
const DRAG_END_PX = 8;

type Phase = 'idle' | 'placing' | 'done';
let phase: Phase = 'idle';
let start: Vec2 | null = null;
let pressedAt: Vec2 | null = null;
let owner: AppStoreApi | null = null;

/** '500.2 cm' below a metre, '500.2 cm (5.00 m)' above. */
export function formatDistance(cm: number): string {
  const text = `${cm.toFixed(1)} cm`;
  return cm >= 100 ? `${text} (${(cm / 100).toFixed(2)} m)` : text;
}

const distance = (a: Vec2, b: Vec2): number => Math.hypot(b.x - a.x, b.y - a.y);

function adopt(store: AppStoreApi): void {
  if (owner !== store) {
    phase = 'idle';
    start = null;
    pressedAt = null;
    owner = store;
  }
}

function clear(store: AppStoreApi): void {
  phase = 'idle';
  start = null;
  pressedAt = null;
  owner = store;
  store.getState().setOverlay(null);
}

/**
 * Where a click lands. Shift keeps the line at 0/45/90 degrees from the start (and wins over snapping); otherwise the
 * point snaps to walls and items (R-52, M6), unless Alt is held or snapping is switched off.
 */
export function measurePoint(
  i: PointerInput,
  store: AppStoreApi,
  from: Vec2 | null,
): { point: Vec2; snapped: boolean } {
  if (i.shift && from) return { point: constrainAngle(from, i.world), snapped: false };
  if (i.alt || !globalStore.getState().settings.snapping) return { point: i.world, snapped: false };
  const s = store.getState();
  const hit = snapMeasurePoint(
    i.world,
    selectGeometry(s),
    selectActivePlacements(s),
    measureSnapToleranceCm(i.cmPerScreenPx),
  );
  return { point: hit.point, snapped: hit.target !== null };
}

function complete(store: AppStoreApi, end: Vec2, snapped: boolean): void {
  if (!start) return;
  phase = 'done';
  store.getState().setOverlay({ kind: 'measure', a: start, b: end, snapped });
}

function press(i: PointerInput, { store }: ToolContext): void {
  if (i.button !== 0) return;
  adopt(store);
  if (phase === 'placing' && start) {
    const end = measurePoint(i, store, start);
    complete(store, end.point, end.snapped);
    return;
  }
  const first = measurePoint(i, store, null);
  phase = 'placing';
  start = first.point;
  pressedAt = i.screen;
  store.getState().setOverlay({ kind: 'measure', a: first.point, b: first.point, snapped: first.snapped });
}

function follow(i: PointerInput, { store }: ToolContext): void {
  adopt(store);
  if (phase === 'placing' && start) {
    const end = measurePoint(i, store, start);
    store.getState().setOverlay({ kind: 'measure', a: start, b: end.point, snapped: end.snapped });
  } else if (phase === 'idle') {
    // Before the first click: show where it would land.
    const at = measurePoint(i, store, null);
    if (at.snapped) store.getState().setOverlay({ kind: 'measure', a: at.point, b: null, snapped: true });
    else if (store.getState().toolOverlay !== null) store.getState().setOverlay(null);
  }
}

/**
 * Measure (M, R-52): click two points, or drag between them; the distance is read from the calibrated plan. The
 * points snap to wall corners and faces and to item corners and edges (M6), Shift constrains the line to 0/45/90
 * degrees, Alt turns snapping off, Esc clears.
 */
export const measureTool: Tool = {
  id: 'measure',
  cursor: () => 'crosshair',
  hint: (s) => {
    const o = s.toolOverlay;
    const measured = o?.kind === 'measure' && o.a && o.b ? formatDistance(distance(o.a, o.b)) : null;
    if (phase === 'placing' && measured) return `Measuring ${measured}. Click the end point, Shift for 0/45/90°.`;
    if (phase === 'done' && measured) return `${measured}. Click to measure again, Esc clears`;
    return 'Click the start point. It snaps to walls and items; Alt turns that off.';
  },
  onPointerDown: press,
  onPointerMove: follow,
  onHover: follow,
  onPointerUp(i, { store }) {
    adopt(store);
    if (phase !== 'placing' || !start || !pressedAt) return;
    if (Math.hypot(i.screen.x - pressedAt.x, i.screen.y - pressedAt.y) >= DRAG_END_PX) {
      const end = measurePoint(i, store, start);
      complete(store, end.point, end.snapped);
    }
  },
  cancel({ store }) {
    const had = phase !== 'idle';
    clear(store);
    return had;
  },
  deactivate({ store }) {
    clear(store);
  },
};

/** A green ring: "this point is snapped to a wall or an item". */
function drawSnapMarker(rc: RenderContext, world: Vec2): void {
  const { ctx, vp } = rc;
  const p = vp.worldToScreen(world);
  ctx.beginPath();
  ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = SNAP_COLOR;
  ctx.stroke();
}

/** Draws `overlay.kind === 'measure'` (called by layers/overlays.ts): the line and its distance. */
export function drawMeasureOverlay(rc: RenderContext, overlay: ToolOverlayOf<'measure'>): void {
  const { ctx, vp } = rc;
  if (overlay.a && !overlay.b) {
    drawSnapMarker(rc, overlay.a);
    return;
  }
  if (!overlay.a || !overlay.b) return;
  const a = vp.worldToScreen(overlay.a);
  const b = vp.worldToScreen(overlay.b);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgb(255 255 255 / 85%)';
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (overlay.snapped) drawSnapMarker(rc, overlay.b);
  const length = distance(overlay.a, overlay.b);
  if (length === 0) return;
  const text = formatDistance(length);
  ctx.font = '600 12px system-ui, sans-serif';
  const width = ctx.measureText(text).width + 14;
  const x = (a.x + b.x) / 2 - width / 2;
  const y = (a.y + b.y) / 2 - 30;
  ctx.fillStyle = PLAN_COLORS.accent;
  ctx.beginPath();
  ctx.roundRect(x, y, width, 22, 11);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 7, y + 11.5);
}
