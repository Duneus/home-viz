import type { Vec2 } from '@hvm/domain';
import { PLAN_COLORS } from '../../plan2d/draw';
import type { RenderContext } from '../../plan2d/types';
import type { AppStoreApi } from '../../store/store';
import type { PointerInput, Tool, ToolContext, ToolOverlayOf } from './types';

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

function complete(store: AppStoreApi, end: Vec2): void {
  if (!start) return;
  phase = 'done';
  store.getState().setOverlay({ kind: 'measure', a: start, b: end, snapped: false });
}

function press(i: PointerInput, { store }: ToolContext): void {
  if (i.button !== 0) return;
  adopt(store);
  if (phase === 'placing' && start) {
    complete(store, i.world);
    return;
  }
  phase = 'placing';
  start = i.world;
  pressedAt = i.screen;
  store.getState().setOverlay({ kind: 'measure', a: i.world, b: i.world, snapped: false });
}

function follow(i: PointerInput, { store }: ToolContext): void {
  adopt(store);
  if (phase === 'placing' && start) {
    store.getState().setOverlay({ kind: 'measure', a: start, b: i.world, snapped: false });
  }
}

/**
 * Basic measure (M, R-52 as shipped in M1): click two points, or drag between them; the distance is read from the
 * calibrated plan, unsnapped. WP-40 takes this tool over to add snapping and the walkway readout.
 */
export const measureTool: Tool = {
  id: 'measure',
  cursor: () => 'crosshair',
  hint: (s) => {
    const o = s.toolOverlay;
    const measured = o?.kind === 'measure' && o.a && o.b ? formatDistance(distance(o.a, o.b)) : null;
    if (phase === 'placing' && measured) return `Measuring ${measured}. Click the end point.`;
    if (phase === 'done' && measured) return `${measured}. Click to measure something else, Esc to clear.`;
    return 'Click the start point of what you want to measure.';
  },
  onPointerDown: press,
  onPointerMove: follow,
  onHover: follow,
  onPointerUp(i, { store }) {
    adopt(store);
    if (phase !== 'placing' || !start || !pressedAt) return;
    if (Math.hypot(i.screen.x - pressedAt.x, i.screen.y - pressedAt.y) >= DRAG_END_PX) complete(store, i.world);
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

/** Draws `overlay.kind === 'measure'` (called by layers/overlays.ts): the line and its distance. */
export function drawMeasureOverlay(rc: RenderContext, overlay: ToolOverlayOf<'measure'>): void {
  const { ctx, vp } = rc;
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
