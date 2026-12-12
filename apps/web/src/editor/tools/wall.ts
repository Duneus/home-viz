import { addWalls, type DrawSnapTarget, parseLengthCm, snapDrawPoint, type Vec2 } from '@hvm/domain';
import { PLAN_COLORS } from '../../plan2d/draw';
import { drawLabel, lengthText, STRUCTURE_COLORS } from '../../plan2d/layers/structureDraw';
import { GRID_CM } from '../../plan2d/planInput';
import type { RenderContext } from '../../plan2d/types';
import { globalStore } from '../../store/globalStore';
import { selectGeometry } from '../../store/selectors';
import type { AppState, AppStoreApi } from '../../store/store';
import { newId, runStructureOp } from '../actions/structure';
import type { PointerInput, Tool, ToolContext, ToolOverlayOf } from './types';

/** Endpoint and centre-line snaps reach this far (R-22: 10 screen px). */
const SNAP_PX = 10;
/** A press-drag-release longer than this draws a wall from the press point to the release point. */
const DRAG_DRAW_PX = 6;
/** Two clicks closer than this (screen px) are a double-click: the chain ends. */
const SAME_POINT_PX = 3;
const TYPING_KEYS = /^[0-9.,]$/;

interface Chain {
  /** Vertices placed so far; every segment between them is already a wall (one history step each, A§7.3). */
  points: Vec2[];
  /** `docVersion` and history depth after our last commit; any other change is noticed by the watcher. */
  version: number;
  depth: number;
  typed: string;
  committing: boolean;
  unwatch: () => void;
}

let chain: Chain | null = null;
let cursor: { point: Vec2; snap: DrawSnapTarget | null } | null = null;
/** Set on pointer-down when it started the chain, to turn press-drag-release into a wall. */
let press: { screen: Vec2; startedChain: boolean } | null = null;

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const last = (c: Chain): Vec2 => c.points[c.points.length - 1] as Vec2;

function showOverlay(store: AppStoreApi): void {
  store.getState().setOverlay({
    kind: 'wall-chain',
    points: chain ? [...chain.points] : [],
    cursor: cursor?.point ?? null,
    snap: cursor?.snap ?? null,
    typed: chain?.typed ?? '',
  });
}

/** The point under the pointer after snapping: endpoints, centre-lines, 0/45/90 degrees (dominant angle), grid (R-22). */
function snapPoint(s: AppState, i: PointerInput, anchor: Vec2 | null): { point: Vec2; snap: DrawSnapTarget | null } {
  const settings = globalStore.getState().settings;
  const enabled = settings.snapping && !i.alt;
  const r = snapDrawPoint({
    point: i.world,
    anchor,
    walls: s.doc.walls,
    geometry: selectGeometry(s),
    dominantAngleDeg: s.doc.settings.dominantAngleDeg,
    toleranceCm: SNAP_PX * i.cmPerScreenPx,
    enabled,
  });
  if (enabled && settings.grid && r.target === null) {
    return {
      point: { x: Math.round(r.point.x / GRID_CM) * GRID_CM, y: Math.round(r.point.y / GRID_CM) * GRID_CM },
      snap: null,
    };
  }
  return { point: r.point, snap: r.target };
}

function finish(store: AppStoreApi): void {
  chain?.unwatch();
  chain = null;
  press = null;
  store.getState().setOverlay(null);
}

function begin(store: AppStoreApi, point: Vec2): void {
  const unwatch = store.subscribe(
    (s) => s.docVersion,
    (version) => {
      const c = chain;
      if (!c || c.committing || version === c.version) return;
      // Undo of our own last segment steps the chain back one vertex; anything else ends it.
      const { history } = store.getState();
      if (history.past.length === c.depth - 1 && c.points.length >= 2) {
        c.points.pop();
        c.version = version;
        c.depth = history.past.length;
        showOverlay(store);
      } else finish(store);
    },
  );
  chain = {
    points: [point],
    version: store.getState().docVersion,
    depth: store.getState().history.past.length,
    typed: '',
    committing: false,
    unwatch,
  };
}

/** Commits the segment last -> b as one history step and moves the chain on; false when nothing was written. */
function commitSegment(store: AppStoreApi, b: Vec2): boolean {
  const c = chain;
  if (!c) return false;
  const a = last(c);
  const id = newId();
  c.committing = true;
  const result = runStructureOp(store, 'Draw wall', (d) => addWalls(d, [{ id, a, b }]));
  c.committing = false;
  if (!result) return false;
  if (result.value.droppedWallIds.includes(id)) {
    store.getState().pushToast({ kind: 'info', text: 'That wall would be too short.' });
    return false;
  }
  c.version = store.getState().docVersion;
  c.depth = store.getState().history.past.length;
  c.typed = '';
  const closes = c.points.length >= 3 && dist(b, c.points[0] as Vec2) < 0.5;
  c.points.push(b);
  if (closes) finish(store);
  else showOverlay(store);
  return true;
}

function commitTyped(store: AppStoreApi): void {
  const c = chain;
  if (!c) return;
  const length = parseLengthCm(c.typed);
  if (length === null || length <= 0) {
    store.getState().pushToast({ kind: 'info', text: 'Enter a length like 160, 160cm or 1.6m.' });
    return;
  }
  const from = last(c);
  const toward = cursor?.point;
  const d = toward ? dist(from, toward) : 0;
  if (!toward || d < 0.5) {
    store.getState().pushToast({ kind: 'info', text: 'Move the pointer to choose a direction first.' });
    return;
  }
  const b = { x: from.x + ((toward.x - from.x) / d) * length, y: from.y + ((toward.y - from.y) / d) * length };
  commitSegment(store, b);
}

function track(i: PointerInput, c: ToolContext): void {
  const s = c.store.getState();
  cursor = snapPoint(s, i, chain ? last(chain) : null);
  showOverlay(c.store);
}

/** Wall chain drawing (R-22): click corner after corner, every segment is one undoable step. */
export const wallTool: Tool = {
  id: 'wall',
  cursor: () => 'crosshair',
  hint: () =>
    chain
      ? 'Click the next corner or type a length + Enter. Double-click or Enter ends.'
      : 'Click to start a wall. Alt turns snapping off.',

  onPointerDown(i, c) {
    if (i.button !== 0) return;
    const s = c.store.getState();
    const at = snapPoint(s, i, chain ? last(chain) : null);
    cursor = at;
    if (!chain) {
      begin(c.store, at.point);
      press = { screen: i.screen, startedChain: true };
      showOverlay(c.store);
      return;
    }
    press = { screen: i.screen, startedChain: false };
    if (dist(at.point, last(chain)) <= Math.max(0.5, SAME_POINT_PX * i.cmPerScreenPx)) {
      finish(c.store); // a double-click, or a click on the last corner
      return;
    }
    commitSegment(c.store, at.point);
  },

  onPointerMove: track,
  onHover: track,

  onPointerUp(i, c) {
    const p = press;
    press = null;
    if (!p?.startedChain || !chain || Math.hypot(i.screen.x - p.screen.x, i.screen.y - p.screen.y) < DRAG_DRAW_PX)
      return;
    const at = snapPoint(c.store.getState(), i, last(chain));
    cursor = at;
    if (dist(at.point, last(chain)) > 0.5) commitSegment(c.store, at.point);
  },

  onKeyDown(e, c) {
    const active = chain;
    if (!active || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === 'Enter') {
      if (active.typed) commitTyped(c.store);
      else finish(c.store);
      return true;
    }
    if (e.key === 'Backspace') {
      active.typed = active.typed.slice(0, -1);
      showOverlay(c.store);
      return true;
    }
    const lengthSuffix = active.typed !== '' && /^[mc]$/i.test(e.key);
    if (TYPING_KEYS.test(e.key) || lengthSuffix) {
      active.typed += e.key.toLowerCase();
      showOverlay(c.store);
      return true;
    }
    return false;
  },

  cancel(c) {
    if (!chain) return false;
    finish(c.store); // Esc drops the rubber band only; the segments already drawn stay
    return true;
  },

  deactivate(c) {
    finish(c.store);
    cursor = null;
  },
};

/** Draws `overlay.kind === 'wall-chain'`: snap marker, rubber band with its live length (called by layers/overlays.ts). */
export function drawWallChainOverlay(rc: RenderContext, overlay: ToolOverlayOf<'wall-chain'>): void {
  const { ctx, vp, input } = rc;
  const at = overlay.cursor;
  if (!at) return;
  const to = vp.worldToScreen(at);
  const from = overlay.points.length > 0 ? vp.worldToScreen(overlay.points[overlay.points.length - 1] as Vec2) : null;

  if (from) {
    const thickness = Math.max(2, input.doc.settings.defaultWallThicknessCm * vp.pxPerCm);
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.lineWidth = thickness;
    ctx.strokeStyle = STRUCTURE_COLORS.rubber;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = PLAN_COLORS.accent;
    ctx.stroke();
    ctx.restore();
  }

  if (overlay.snap?.kind === 'angle' && from) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    ctx.save();
    ctx.setLineDash([2, 5]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = PLAN_COLORS.accent;
    ctx.beginPath();
    ctx.moveTo(from.x - (dx / len) * 400, from.y - (dy / len) * 400);
    ctx.lineTo(to.x + (dx / len) * 400, to.y + (dy / len) * 400);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.fillStyle = PLAN_COLORS.handleFill;
  ctx.beginPath();
  if (overlay.snap?.kind === 'endpoint') ctx.arc(to.x, to.y, 8, 0, Math.PI * 2);
  else if (overlay.snap?.kind === 'centreline') {
    ctx.moveTo(to.x, to.y - 7);
    ctx.lineTo(to.x + 7, to.y);
    ctx.lineTo(to.x, to.y + 7);
    ctx.lineTo(to.x - 7, to.y);
    ctx.closePath();
  } else ctx.arc(to.x, to.y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  if (from) {
    const length = Math.hypot(
      at.x - (overlay.points[overlay.points.length - 1] as Vec2).x,
      at.y - (overlay.points[overlay.points.length - 1] as Vec2).y,
    );
    const typed = overlay.typed !== '';
    const text = typed ? `${overlay.typed}|` : lengthText(length);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const gap = Math.max(14, (input.doc.settings.defaultWallThicknessCm * vp.pxPerCm) / 2 + 12);
    drawLabel(ctx, text, (from.x + to.x) / 2 + (dy / len) * gap, (from.y + to.y) / 2 - (dx / len) * gap, typed);
  }
}
