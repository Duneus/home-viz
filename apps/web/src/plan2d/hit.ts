import {
  distanceToSegment,
  type EndRef,
  type Id,
  type Opening,
  obbCorners,
  type Placement,
  pointOnWall,
  rotateDeg,
  type Vec2,
  type Wall,
} from '@hvm/domain';
import type { Selection } from '../store/store';
import type { PlanRenderInput } from './types';

export type Hit =
  | { kind: 'wall-endpoint'; ref: EndRef }
  | { kind: 'wall'; wallId: Id }
  | { kind: 'opening'; openingId: Id; part: 'body' | 'start' | 'end' }
  | { kind: 'item'; placementId: Id }
  | { kind: 'item-rotate'; placementId: Id }
  | { kind: 'proposal-wall'; tempId: string };

/** Pointer tolerance of every hit test in the plan view, in screen px. */
export const HIT_TOLERANCE_PX = 6;
/** Drawn radius of a handle dot; shared by the handle drawing helpers (WP-20/30) and the hit test. */
export const HANDLE_RADIUS_PX = 5;
/** The item rotation handle sits this far (screen px) beyond the back edge (-y side) of the item. */
export const ROTATE_HANDLE_OFFSET_PX = 26;

/** World position of the rotation handle of `p` (A§7.6): beyond the middle of its back edge. */
export function itemRotateHandle(p: Placement, cmPerScreenPx: number): Vec2 {
  const local = rotateDeg({ x: 0, y: -(p.depthCm / 2) - ROTATE_HANDLE_OFFSET_PX * cmPerScreenPx }, p.rotationDeg);
  return { x: p.xCm + local.x, y: p.yCm + local.y };
}

/** World positions of the two ends of an opening (centre-line), the "start"/"end" resize handles. */
export function openingEnds(wall: Wall, o: Opening): { start: Vec2; end: Vec2 } {
  return {
    start: pointOnWall(wall, o.offsetCm - o.widthCm / 2),
    end: pointOnWall(wall, o.offsetCm + o.widthCm / 2),
  };
}

export const placementCorners = (p: Placement, marginCm = 0): Vec2[] =>
  obbCorners({
    center: { x: p.xCm, y: p.yCm },
    halfW: p.widthCm / 2 + marginCm,
    halfD: p.depthCm / 2 + marginCm,
    rotationDeg: p.rotationDeg,
  });

/** Placements of the layout shown by `input`, in draw order (the last one is on top). */
export function layoutPlacements(input: Pick<PlanRenderInput, 'doc' | 'layoutId'>): Placement[] {
  if (input.layoutId === null) return [];
  return Object.values(input.doc.placements)
    .filter((p) => p.layoutId === input.layoutId)
    .sort((a, b) => a.sortIndex - b.sortIndex);
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

function pointInPlacement(world: Vec2, p: Placement, marginCm: number): boolean {
  const l = rotateDeg({ x: world.x - p.xCm, y: world.y - p.yCm }, -p.rotationDeg);
  return Math.abs(l.x) <= p.widthCm / 2 + marginCm && Math.abs(l.y) <= p.depthCm / 2 + marginCm;
}

/** Distance from `world` to the part of an opening along its wall, or Infinity when the point is outside it. */
function distToOpening(world: Vec2, wall: Wall, o: Opening, tolCm: number): number {
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return Number.POSITIVE_INFINITY;
  const ux = dx / length;
  const uy = dy / length;
  const s = (world.x - wall.a.x) * ux + (world.y - wall.a.y) * uy;
  const across = Math.abs(-(world.x - wall.a.x) * uy + (world.y - wall.a.y) * ux);
  const half = o.widthCm / 2;
  if (Math.abs(s - o.offsetCm) > half + tolCm || across > wall.thicknessCm / 2 + tolCm) return Number.POSITIVE_INFINITY;
  return across;
}

function structureHit(world: Vec2, tolCm: number, handleTolCm: number, input: PlanRenderInput): Hit | null {
  const { doc, selection } = input;

  // Handles belong to the selection: endpoints of selected walls, ends of selected openings.
  if (selection.kind === 'structure') {
    let best: { hit: Hit; d: number } | null = null;
    const consider = (hit: Hit, p: Vec2) => {
      const d = dist(world, p);
      if (d <= handleTolCm && (!best || d < best.d)) best = { hit, d };
    };
    for (const id of selection.wallIds) {
      const w = doc.walls[id];
      if (!w) continue;
      consider({ kind: 'wall-endpoint', ref: { wallId: id, end: 'a' } }, w.a);
      consider({ kind: 'wall-endpoint', ref: { wallId: id, end: 'b' } }, w.b);
    }
    for (const id of selection.openingIds) {
      const o = doc.openings[id];
      const w = o && doc.walls[o.wallId];
      if (!o || !w) continue;
      const ends = openingEnds(w, o);
      consider({ kind: 'opening', openingId: id, part: 'start' }, ends.start);
      consider({ kind: 'opening', openingId: id, part: 'end' }, ends.end);
    }
    if (best) return (best as { hit: Hit }).hit;
  }

  let openingHit: { id: Id; d: number } | null = null;
  for (const o of Object.values(doc.openings)) {
    const w = doc.walls[o.wallId];
    if (!w) continue;
    const d = distToOpening(world, w, o, tolCm);
    if (d < (openingHit?.d ?? Number.POSITIVE_INFINITY)) openingHit = { id: o.id, d };
  }
  if (openingHit) return { kind: 'opening', openingId: openingHit.id, part: 'body' };

  let wallHit: { id: Id; d: number } | null = null;
  for (const w of Object.values(doc.walls)) {
    const d = distanceToSegment({ p: w.a, q: w.b }, world) - w.thicknessCm / 2;
    if (d <= tolCm && d < (wallHit?.d ?? Number.POSITIVE_INFINITY)) wallHit = { id: w.id, d };
  }
  if (wallHit) return { kind: 'wall', wallId: wallHit.id };

  let proposalHit: { id: string; d: number } | null = null;
  for (const w of input.proposal?.result.walls ?? []) {
    const d = distanceToSegment({ p: w.a, q: w.b }, world) - w.thicknessCm / 2;
    if (d <= tolCm && d < (proposalHit?.d ?? Number.POSITIVE_INFINITY)) proposalHit = { id: w.tempId, d };
  }
  return proposalHit ? { kind: 'proposal-wall', tempId: proposalHit.id } : null;
}

function furnishHit(world: Vec2, tolCm: number, handleTolCm: number, cmPerScreenPx: number, input: PlanRenderInput) {
  const placements = layoutPlacements(input);
  const { selection } = input;
  if (selection.kind === 'items' && selection.placementIds.length === 1) {
    const p = placements.find((q) => q.id === selection.placementIds[0]);
    if (p && !p.locked && dist(world, itemRotateHandle(p, cmPerScreenPx)) <= handleTolCm) {
      return { kind: 'item-rotate', placementId: p.id } satisfies Hit;
    }
  }
  for (let i = placements.length - 1; i >= 0; i--) {
    const p = placements[i];
    if (p && pointInPlacement(world, p, tolCm / 2)) return { kind: 'item', placementId: p.id } satisfies Hit;
  }
  return null;
}

/**
 * Pure. Priority: handles (wall endpoints and opening ends of the selection, the rotation handle of the selected
 * item) -> items (top-most by sortIndex) -> openings -> walls (within `tolCm` of the wall body) -> proposal walls.
 * Step filtering per R-27: Plan setup only finds walls and openings, Furnish only items. `cmPerScreenPx` defaults to
 * the scale at which `tolCm` is `HIT_TOLERANCE_PX` screen pixels.
 */
export function hitTest(
  world: Vec2,
  tolCm: number,
  input: PlanRenderInput,
  cmPerScreenPx: number = tolCm / HIT_TOLERANCE_PX,
): Hit | null {
  const handleTolCm = Math.max(tolCm, (HANDLE_RADIUS_PX + 3) * cmPerScreenPx);
  return input.step === 'setup'
    ? structureHit(world, tolCm, handleTolCm, input)
    : furnishHit(world, tolCm, handleTolCm, cmPerScreenPx, input);
}

/* ---- Rectangle selection (marquee filters) ---- */

const inRect = (p: Vec2, min: Vec2, max: Vec2) => p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y;

function segmentTouchesRect(a: Vec2, b: Vec2, min: Vec2, max: Vec2): boolean {
  if (inRect(a, min, max) || inRect(b, min, max)) return true;
  // Liang-Barsky clip of the segment against the rectangle.
  let t0 = 0;
  let t1 = 1;
  const d = { x: b.x - a.x, y: b.y - a.y };
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      t0 = Math.max(t0, r);
    } else {
      if (r < t0) return false;
      t1 = Math.min(t1, r);
    }
    return true;
  };
  return (
    clip(-d.x, a.x - min.x) && clip(d.x, max.x - a.x) && clip(-d.y, a.y - min.y) && clip(d.y, max.y - a.y) && t0 <= t1
  );
}

/** Walls and openings touched by the world rectangle a-b (Plan setup marquee, R-27). Null when nothing is. */
export function structureInRect(input: PlanRenderInput, a: Vec2, b: Vec2): Selection {
  const min = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
  const max = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };
  const wallIds = Object.values(input.doc.walls)
    .filter((w) => segmentTouchesRect(w.a, w.b, min, max))
    .map((w) => w.id);
  const openingIds = Object.values(input.doc.openings)
    .filter((o) => {
      const w = input.doc.walls[o.wallId];
      return w ? inRect(pointOnWall(w, o.offsetCm), min, max) : false;
    })
    .map((o) => o.id);
  return wallIds.length + openingIds.length === 0 ? { kind: 'none' } : { kind: 'structure', wallIds, openingIds };
}

/** Items of the shown layout whose footprint touches the world rectangle a-b (Furnish marquee). */
export function itemsInRect(input: PlanRenderInput, a: Vec2, b: Vec2): Selection {
  const min = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
  const max = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };
  const rectCorners = [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }];
  const placementIds = layoutPlacements(input)
    .filter((p) => {
      const corners = placementCorners(p);
      if (corners.some((c) => inRect(c, min, max))) return true;
      if (rectCorners.some((c) => pointInPlacement(c, p, 0))) return true;
      return corners.some((c, i) => segmentTouchesRect(c, corners[(i + 1) % 4] as Vec2, min, max));
    })
    .map((p) => p.id);
  return placementIds.length === 0 ? { kind: 'none' } : { kind: 'items', placementIds };
}

/** The marquee filter of the current step. */
export const marqueeSelection = (input: PlanRenderInput, a: Vec2, b: Vec2): Selection =>
  input.step === 'setup' ? structureInRect(input, a, b) : itemsInRect(input, a, b);
