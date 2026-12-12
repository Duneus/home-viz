import type { RectPx, Vec2 } from '@hvm/domain';
import { clampRoi } from '../../detection/roi';
import { drawLabel } from '../../plan2d/layers/structureDraw';
import type { RenderContext } from '../../plan2d/types';
import { selectCmPerPx } from '../../store/selectors';
import type { AppStoreApi } from '../../store/store';
import type { PointerInput, Tool, ToolContext, ToolOverlayOf } from './types';

/** A region smaller than this (cm, each side) cannot hold a floor plan. */
const MIN_REGION_CM = 100;

let from: Vec2 | null = null;
let owner: AppStoreApi | null = null;

function reset(store: AppStoreApi): void {
  from = null;
  owner = store;
  if (store.getState().toolOverlay?.kind === 'region') store.getState().setOverlay(null);
}

function adopt(store: AppStoreApi): void {
  if (owner !== store) {
    from = null;
    owner = store;
  }
}

/** The plan's size in world cm, to keep the box on the image. */
function planBoundsCm(store: AppStoreApi): Vec2 | null {
  const s = store.getState();
  const scale = selectCmPerPx(s);
  if (!s.plan || scale === null) return null;
  return { x: s.plan.widthPx * scale, y: s.plan.heightPx * scale };
}

const clampTo = (p: Vec2, bounds: Vec2 | null): Vec2 =>
  bounds ? { x: Math.min(Math.max(0, p.x), bounds.x), y: Math.min(Math.max(0, p.y), bounds.y) } : p;

function press(i: PointerInput, { store }: ToolContext): void {
  if (i.button !== 0) return;
  adopt(store);
  from = clampTo(i.world, planBoundsCm(store));
  store.getState().setOverlay({ kind: 'region', a: from, b: from });
}

function follow(i: PointerInput, { store }: ToolContext): void {
  adopt(store);
  if (from) store.getState().setOverlay({ kind: 'region', a: from, b: clampTo(i.world, planBoundsCm(store)) });
}

function release(i: PointerInput, { store }: ToolContext): void {
  adopt(store);
  if (!from) return;
  const a = from;
  const b = clampTo(i.world, planBoundsCm(store));
  const s = store.getState();
  const scale = selectCmPerPx(s);
  const plan = s.plan;
  from = null;
  if (!plan || scale === null) {
    reset(store);
    return;
  }
  if (Math.abs(a.x - b.x) < MIN_REGION_CM || Math.abs(a.y - b.y) < MIN_REGION_CM) {
    s.pushToast({ kind: 'info', text: 'That region is too small. Drag a box around the whole floor plan.' });
    reset(store);
    return;
  }
  const roiPx = clampRoi(
    {
      x: Math.min(a.x, b.x) / scale,
      y: Math.min(a.y, b.y) / scale,
      width: Math.abs(a.x - b.x) / scale,
      height: Math.abs(a.y - b.y) / scale,
    },
    plan,
  );
  s.setDetectionUi({ draftParams: { ...s.detectionUi.draftParams, roiPx } });
  s.setTool('select'); // the dialog's region overlay takes over (useDetectionSubscriptions)
}

/** Detect-region tool (R-16): drag a box; the dialog shows it and Run uses it. */
export const detectRegionTool: Tool = {
  id: 'detect-region',
  cursor: () => 'crosshair',
  hint: () => (from ? 'Release to set the region' : 'Drag a box around the floor plan'),
  onPointerDown: press,
  onPointerMove: follow,
  onHover: follow,
  onPointerUp: release,
  cancel({ store }) {
    if (!from) return false;
    reset(store);
    return true;
  },
  deactivate({ store }) {
    adopt(store);
    from = null;
  },
};

const REGION_COLORS = { line: '#1d6fa5', fill: 'rgb(29 111 165 / 8%)', dim: 'rgb(20 24 28 / 28%)' } as const;

/** The region as a rectangle in world cm. */
export function regionOfRoi(roi: RectPx, cmPerPx: number): { a: Vec2; b: Vec2 } {
  return {
    a: { x: roi.x * cmPerPx, y: roi.y * cmPerPx },
    b: { x: (roi.x + roi.width) * cmPerPx, y: (roi.y + roi.height) * cmPerPx },
  };
}

/** Draws `overlay.kind === 'region'` (called by layers/overlays.ts): the search box, the plan outside it dimmed. */
export function drawRegionOverlay(rc: RenderContext, overlay: ToolOverlayOf<'region'>): void {
  const { ctx, vp, input } = rc;
  const a = vp.worldToScreen(overlay.a);
  const b = vp.worldToScreen(overlay.b);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(a.x - b.x);
  const h = Math.abs(a.y - b.y);

  const raster = input.raster;
  const tol = vp.cmPerPx; // one raster px
  const whole =
    raster !== null &&
    Math.min(overlay.a.x, overlay.b.x) <= tol &&
    Math.min(overlay.a.y, overlay.b.y) <= tol &&
    Math.max(overlay.a.x, overlay.b.x) >= raster.widthPx * vp.cmPerPx - tol &&
    Math.max(overlay.a.y, overlay.b.y) >= raster.heightPx * vp.cmPerPx - tol;
  if (raster && !whole) {
    const p0 = vp.worldToScreen({ x: 0, y: 0 });
    const p1 = vp.worldToScreen({ x: raster.widthPx * vp.cmPerPx, y: raster.heightPx * vp.cmPerPx });
    ctx.beginPath();
    ctx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    ctx.rect(x, y, w, h);
    ctx.fillStyle = REGION_COLORS.dim;
    ctx.fill('evenodd');
  }
  ctx.fillStyle = REGION_COLORS.fill;
  ctx.fillRect(x, y, w, h);
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 5]);
  ctx.strokeStyle = REGION_COLORS.line;
  ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
  ctx.setLineDash([]);
  if (!whole && w > 90 && h > 30) {
    const widthM = Math.abs(overlay.a.x - overlay.b.x) / 100;
    const heightM = Math.abs(overlay.a.y - overlay.b.y) / 100;
    drawLabel(ctx, `Search here: ${widthM.toFixed(1)} x ${heightM.toFixed(1)} m`, x + 70, y + 16, true);
  }
}
