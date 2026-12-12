import {
  clearSpanOf,
  type Id,
  MIN_OPENING_GAP_CM,
  MIN_OPENING_WIDTH_CM,
  type Opening,
  type ProjectDoc,
  updateOpening,
  type Vec2,
  type Wall,
} from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { GestureController, GesturePointer } from './types';

/**
 * The stretch of the wall the opening may occupy: its clear span, narrowed by the 5 cm gap to the nearest opening on
 * each side. A drag never leaves it, so an opening never jumps over its neighbour.
 */
export function freeInterval(doc: ProjectDoc, openingId: Id): { lo: number; hi: number } | null {
  const o = doc.openings[openingId];
  if (!o || !(o.wallId in doc.walls)) return null;
  const span = clearSpanOf(doc.walls, o.wallId);
  let lo = span.startCm;
  let hi = span.endCm;
  for (const p of Object.values(doc.openings)) {
    if (p.wallId !== o.wallId || p.id === o.id) continue;
    if (p.offsetCm < o.offsetCm) lo = Math.max(lo, p.offsetCm + p.widthCm / 2 + MIN_OPENING_GAP_CM);
    else hi = Math.min(hi, p.offsetCm - p.widthCm / 2 - MIN_OPENING_GAP_CM);
  }
  return { lo, hi };
}

/**
 * Where an opening's centre ends up when it is asked to go to `desired`: slid against the clear span or its
 * neighbours, never resized (R-24). Null when the full width does not fit between them.
 */
export function clampOpeningOffset(doc: ProjectDoc, openingId: Id, desired: number): number | null {
  const o = doc.openings[openingId];
  const free = freeInterval(doc, openingId);
  if (!o || !free) return null;
  const half = o.widthCm / 2;
  if (free.hi - free.lo < o.widthCm) return null;
  return Math.min(free.hi - half, Math.max(free.lo + half, desired));
}

/** Distance along the wall (cm from `a`) of the point of the wall's centre-line nearest to `p`. */
function alongWall(wall: Wall, p: Vec2): number {
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = Math.hypot(dx, dy);
  return length > 0 ? ((p.x - wall.a.x) * dx + (p.y - wall.a.y) * dy) / length : 0;
}

const INERT: GestureController = { move() {}, commit() {}, cancel() {} };

/**
 * Move an opening along its wall, or resize it from one end (R-24). Both clamp against the clear span and the
 * neighbours (slide, never shrink); a resize keeps the opposite end fixed and at least 30 cm. Positions snap to whole
 * centimetres unless Alt is held.
 */
export function beginOpeningDrag(
  store: AppStoreApi,
  openingId: Id,
  part: 'body' | 'start' | 'end',
  start: GesturePointer,
): GestureController {
  const doc = store.getState().doc;
  const opening: Opening | undefined = doc.openings[openingId];
  const wall = opening && doc.walls[opening.wallId];
  const free = opening ? freeInterval(doc, openingId) : null;
  if (!opening || !wall || !free) return INERT;

  const s0 = alongWall(wall, start.world);
  const edge0 = opening.offsetCm - opening.widthCm / 2;
  const edge1 = opening.offsetCm + opening.widthCm / 2;
  store.getState().beginGesture({
    kind: part === 'body' ? 'opening-move' : 'opening-resize',
    label: part === 'body' ? 'Move opening' : 'Resize opening',
    subjectIds: [openingId],
  });

  const place = (p: GesturePointer): { offsetCm: number; widthCm: number } => {
    const raw = alongWall(wall, p.world) - s0;
    const snap = (v: number) => (p.alt ? v : Math.round(v));
    if (part === 'body') {
      const half = opening.widthCm / 2;
      const lo = free.lo + half;
      const hi = Math.max(lo, free.hi - half);
      return { offsetCm: Math.min(hi, Math.max(lo, snap(opening.offsetCm + raw))), widthCm: opening.widthCm };
    }
    if (part === 'start') {
      const e = Math.min(edge1 - MIN_OPENING_WIDTH_CM, Math.max(free.lo, snap(edge0 + raw)));
      return { offsetCm: (e + edge1) / 2, widthCm: edge1 - e };
    }
    const e = Math.max(edge0 + MIN_OPENING_WIDTH_CM, Math.min(free.hi, snap(edge1 + raw)));
    return { offsetCm: (edge0 + e) / 2, widthCm: e - edge0 };
  };

  return {
    move(p) {
      const target = place(p);
      store.getState().updateGesture((d) => {
        updateOpening(d, openingId, target);
      });
    },
    commit() {
      store.getState().commitGesture();
    },
    cancel() {
      store.getState().cancelGesture();
    },
  };
}
