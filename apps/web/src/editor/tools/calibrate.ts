import type { Vec2 } from '@hvm/domain';
import { cursorStore } from '../../plan2d/cursorStore';
import { PLAN_COLORS } from '../../plan2d/draw';
import type { RenderContext } from '../../plan2d/types';
import { selectCmPerPx } from '../../store/selectors';
import type { AppStoreApi } from '../../store/store';
import { askLength, closeCalibrationDialogs } from './calibrateFlow';
import type { PointerInput, Tool, ToolContext, ToolOverlayOf } from './types';

/** A drag longer than this (CSS px) ends the line on release, like a second click would. */
const DRAG_END_PX = 8;
/** A second point closer than this (CSS px) to the first one is a double click, not a line. */
const MIN_LINE_SCREEN_PX = 4;

type Phase = 'idle' | 'first' | 'asking';
let phase: Phase = 'idle';
/** The line, in world coordinates (cm; raster px before the first calibration). */
let first: Vec2 | null = null;
let pressedAt: Vec2 | null = null;
/** The second point, clicked but not yet released. */
let ending: Vec2 | null = null;
/** The project the state above belongs to (each open project has its own store). */
let owner: AppStoreApi | null = null;

/** `to` rotated about `from` onto the nearest multiple of `stepDeg` (Shift constrains to 0/45/90 degrees, R-11). */
export function constrainAngle(from: Vec2, to: Vec2, stepDeg = 45): Vec2 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return to;
  const step = (stepDeg * Math.PI) / 180;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

const cmPerPxOf = (store: AppStoreApi): number => selectCmPerPx(store.getState()) ?? 1;
const rasterOf = (store: AppStoreApi, world: Vec2): Vec2 => {
  const s = cmPerPxOf(store);
  return { x: world.x / s, y: world.y / s };
};

/** Forgets the line and closes the length prompt: back to the first click. Also what cancelling the prompt does. */
export function resetCalibrateTool(store: AppStoreApi): void {
  phase = 'idle';
  first = null;
  pressedAt = null;
  ending = null;
  owner = store;
  closeCalibrationDialogs();
  store.getState().setOverlay(null);
}

/** A line left over from another project must not leak into this one. */
function adopt(store: AppStoreApi): void {
  if (owner !== store) {
    phase = 'idle';
    first = null;
    pressedAt = null;
    ending = null;
    owner = store;
  }
}

function finish(store: AppStoreApi, end: Vec2): void {
  if (!first) return;
  phase = 'asking';
  store.getState().setOverlay({ kind: 'calibrate', p1: first, cursor: end });
  askLength({ store, p1: rasterOf(store, first), p2: rasterOf(store, end) });
}

const endPoint = (i: PointerInput): Vec2 => (first && i.shift ? constrainAngle(first, i.world) : i.world);

function press(i: PointerInput, { store }: ToolContext): void {
  if (i.button !== 0) return;
  adopt(store);
  if (phase === 'first' && first) {
    const end = endPoint(i);
    const screenGap = Math.hypot(end.x - first.x, end.y - first.y) / i.cmPerScreenPx;
    // The prompt opens on release: a dialog that opens during the press would lose the focus to the mouse-down.
    if (screenGap >= MIN_LINE_SCREEN_PX) ending = end;
    return;
  }
  // A new line: the first click, or a click after the length prompt was dismissed with Esc.
  closeCalibrationDialogs();
  phase = 'first';
  first = i.world;
  pressedAt = i.screen;
  store.getState().setOverlay({ kind: 'calibrate', p1: i.world, cursor: i.world });
}

function follow(i: PointerInput, { store }: ToolContext): void {
  adopt(store);
  if (phase === 'first' && first) store.getState().setOverlay({ kind: 'calibrate', p1: first, cursor: endPoint(i) });
  // Before the first click the overlay only carries the cursor, for the magnifier.
  else if (phase === 'idle') store.getState().setOverlay({ kind: 'calibrate', p1: null, cursor: i.world });
}

/**
 * Calibrate (C), R-11: click both ends of a length you know (or drag between them), then type its real length.
 * Shift keeps the line straight or at 45 degrees. Works for the first calibration and for recalibration; the length
 * prompt and the recalibration confirmation are `workspace/RecalibrateDialog.tsx`, driven by `calibrateFlow.ts`.
 */
export const calibrateTool: Tool = {
  id: 'calibrate',
  cursor: () => 'crosshair',
  hint: () => {
    switch (phase) {
      case 'idle':
        return 'Step 1 of 2: click one end of a length you know';
      case 'first':
        return 'Step 2 of 2: click the other end. Shift = straight';
      case 'asking':
        return 'Enter the real length, or click to start over';
    }
  },
  onPointerDown: press,
  onPointerMove: follow,
  onHover: follow,
  onPointerUp(i, c) {
    adopt(c.store);
    if (phase !== 'first' || !first) return;
    if (ending) {
      const end = ending;
      ending = null;
      finish(c.store, end);
      return;
    }
    if (!pressedAt) return;
    const dragged = Math.hypot(i.screen.x - pressedAt.x, i.screen.y - pressedAt.y);
    if (dragged >= DRAG_END_PX) finish(c.store, endPoint(i));
  },
  cancel({ store }) {
    const had = phase !== 'idle';
    resetCalibrateTool(store);
    return had;
  },
  deactivate({ store }) {
    resetCalibrateTool(store);
  },
};

/** The hint's phase, for tests. */
export const calibratePhase = (): Phase => phase;

const SIZE = {
  marker: 6,
  line: 2,
  labelPadX: 7,
  labelHeight: 22,
  font: '600 12px system-ui, sans-serif',
} as const;

function marker(rc: RenderContext, p: Vec2): void {
  const { ctx } = rc;
  const s = rc.vp.worldToScreen(p);
  ctx.beginPath();
  ctx.arc(s.x, s.y, SIZE.marker, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s.x - SIZE.marker - 4, s.y);
  ctx.lineTo(s.x + SIZE.marker + 4, s.y);
  ctx.moveTo(s.x, s.y - SIZE.marker - 4);
  ctx.lineTo(s.x, s.y + SIZE.marker + 4);
  ctx.lineWidth = 1;
  ctx.stroke();
}

const LOUPE = { radius: 62, magnify: 4, offset: 86 } as const;

/**
 * The magnifier (R-11): a round window next to the cursor showing the plan pixels around it, magnified, with a
 * crosshair on the point that a click would set. Hidden while the pointer is off the plan.
 */
function drawLoupe(rc: RenderContext, at: Vec2): void {
  const { ctx, vp, input } = rc;
  const raster = input.raster;
  if (raster?.full.kind !== 'single' || cursorStore.getState().world === null) return;
  const scale = vp.cam.zoom * LOUPE.magnify; // screen px per raster px inside the loupe
  const half = LOUPE.radius / scale; // raster px
  const u = at.x / (input.cmPerPx ?? 1);
  const v = at.y / (input.cmPerPx ?? 1);
  const c = vp.worldToScreen(at);
  const x = c.x + LOUPE.offset + LOUPE.radius > vp.widthCss ? c.x - LOUPE.offset : c.x + LOUPE.offset;
  const y = c.y - LOUPE.offset - LOUPE.radius < 0 ? c.y + LOUPE.offset : c.y - LOUPE.offset;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, LOUPE.radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - LOUPE.radius, y - LOUPE.radius, LOUPE.radius * 2, LOUPE.radius * 2);
  ctx.imageSmoothingEnabled = scale < 4; // single pixels stay crisp once they are big
  ctx.drawImage(
    raster.full.bitmap,
    u - half,
    v - half,
    half * 2,
    half * 2,
    x - LOUPE.radius,
    y - LOUPE.radius,
    LOUPE.radius * 2,
    LOUPE.radius * 2,
  );
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, LOUPE.radius, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgb(255 255 255 / 95%)';
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 10, y);
  ctx.lineTo(x + 10, y);
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x, y + 10);
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Draws `overlay.kind === 'calibrate'` (called by layers/overlays.ts): the rubber band with its live length in px. */
export function drawCalibrateOverlay(rc: RenderContext, overlay: ToolOverlayOf<'calibrate'>): void {
  const { ctx, vp, input } = rc;
  if (overlay.cursor) drawLoupe(rc, overlay.cursor);
  if (!overlay.p1) return;
  const end = overlay.cursor;
  const a = vp.worldToScreen(overlay.p1);
  if (end) {
    const b = vp.worldToScreen(end);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineWidth = SIZE.line + 2;
    ctx.strokeStyle = 'rgb(255 255 255 / 85%)';
    ctx.stroke();
    ctx.lineWidth = SIZE.line;
    ctx.strokeStyle = PLAN_COLORS.accent;
    ctx.stroke();
    marker(rc, end);

    const px = Math.hypot(end.x - overlay.p1.x, end.y - overlay.p1.y) / (input.cmPerPx ?? 1);
    const text = `${px.toFixed(px < 100 ? 1 : 0)} px`;
    ctx.font = SIZE.font;
    const width = ctx.measureText(text).width + SIZE.labelPadX * 2;
    const x = (a.x + b.x) / 2 - width / 2;
    const y = (a.y + b.y) / 2 - SIZE.labelHeight - 8;
    ctx.fillStyle = PLAN_COLORS.accent;
    ctx.beginPath();
    ctx.roundRect(x, y, width, SIZE.labelHeight, 11);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + SIZE.labelPadX, y + SIZE.labelHeight / 2 + 0.5);
  }
  marker(rc, overlay.p1);
}
