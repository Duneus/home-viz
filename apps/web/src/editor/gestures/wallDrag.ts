import {
  type DrawSnapTarget,
  type EndRef,
  type Id,
  moveEndpoints,
  moveWalls,
  type ProjectDoc,
  type StructureReport,
  snapDrawPoint,
  type Vec2,
  type Wall,
  wallGeometryCached,
} from '@hvm/domain';
import { GRID_CM } from '../../plan2d/planInput';
import { globalStore } from '../../store/globalStore';
import type { AppStoreApi } from '../../store/store';
import { announceReport } from '../actions/structure';
import type { GestureController, GesturePointer } from './types';

const gridPoint = (p: Vec2): Vec2 => ({
  x: Math.round(p.x / GRID_CM) * GRID_CM,
  y: Math.round(p.y / GRID_CM) * GRID_CM,
});

/** Snapping is on in the app settings and not suspended with Alt (R-22, §2.1d). */
const snapsFor = (p: GesturePointer) => globalStore.getState().settings.snapping && !p.alt;

/** Walls other than `excluded`: what a dragged end or wall may snap to. */
function without(walls: Record<Id, Wall>, excluded: ReadonlySet<Id>): Record<Id, Wall> {
  return Object.fromEntries(Object.entries(walls).filter(([id]) => !excluded.has(id)));
}

/**
 * Endpoint drag (wall-endpoint) and wall-body drag (wall-body) of §2.1d. The gesture's op is absolute (`moveEndpoints`
 * / `moveWalls` from the committed document with the total delta), so preview and commit are the same function.
 *  - an endpoint snaps to other endpoints (joins), centre-lines (T-attachments) and the 0/45/90 degree directions of
 *    its own wall; Alt moves only that end, detaches it and disables snapping;
 *  - a body snaps one of its ends onto another wall's end or centre-line, or onto the grid.
 */
export function beginWallDrag(
  store: AppStoreApi,
  target: { kind: 'endpoint'; ref: EndRef } | { kind: 'body'; wallIds: readonly Id[] },
  start: GesturePointer,
): GestureController {
  const doc = store.getState().doc;
  const geometry = wallGeometryCached(doc.walls, doc.openings);
  const dominantAngleDeg = doc.settings.dominantAngleDeg;
  const outcome: { report: StructureReport | null } = { report: null };

  let compute: (p: GesturePointer) => { delta: Vec2; snap: DrawSnapTarget | null; detach: boolean };
  let apply: (d: ProjectDoc, delta: Vec2, detach: boolean) => void;
  let kind: 'wall-endpoint' | 'wall-body';
  let label: string;
  let subjectIds: Id[];

  if (target.kind === 'endpoint') {
    const { ref } = target;
    const wall = doc.walls[ref.wallId];
    if (!wall) return { move() {}, commit() {}, cancel() {} };
    const origin = ref.end === 'a' ? wall.a : wall.b;
    const anchor = ref.end === 'a' ? wall.b : wall.a;
    const grab: Vec2 = { x: start.world.x - origin.x, y: start.world.y - origin.y };
    // Everything that moves with the dragged end cannot be a snap target for it.
    const join = geometry.topology.ends[ref.wallId]?.[ref.end];
    const moving = new Set<Id>([ref.wallId]);
    if (join?.kind === 'node')
      for (const m of geometry.topology.nodes[join.nodeId]?.members ?? []) moving.add(m.wallId);
    const others = without(doc.walls, moving);
    kind = 'wall-endpoint';
    label = 'Move wall end';
    subjectIds = [ref.wallId];
    compute = (p) => {
      const raw: Vec2 = { x: p.world.x - grab.x, y: p.world.y - grab.y };
      const snapped = snapDrawPoint({
        point: raw,
        anchor,
        walls: others,
        geometry,
        dominantAngleDeg,
        toleranceCm: p.toleranceCm,
        enabled: snapsFor(p),
      });
      const point =
        snapsFor(p) && globalStore.getState().settings.grid && !snapped.target ? gridPoint(raw) : snapped.point;
      return { delta: { x: point.x - origin.x, y: point.y - origin.y }, snap: snapped.target, detach: p.alt };
    };
    apply = (d, delta, detach) => {
      outcome.report = moveEndpoints(d, [ref], delta, { detach });
    };
  } else {
    const ids = [...target.wallIds];
    const moved = new Set(ids);
    const primary = doc.walls[ids[0] as Id];
    if (!primary) return { move() {}, commit() {}, cancel() {} };
    const others = without(doc.walls, moved);
    kind = 'wall-body';
    label = ids.length > 1 ? 'Move walls' : 'Move wall';
    subjectIds = ids;
    compute = (p) => {
      const delta: Vec2 = { x: p.world.x - start.world.x, y: p.world.y - start.world.y };
      if (!snapsFor(p)) return { delta, snap: null, detach: false };
      // Pull whichever end of the first wall comes closest to something snappable onto it.
      let best: { fix: Vec2; d: number; snap: DrawSnapTarget; rank: number } | null = null;
      for (const end of [primary.a, primary.b]) {
        const point = { x: end.x + delta.x, y: end.y + delta.y };
        const r = snapDrawPoint({
          point,
          anchor: null,
          walls: others,
          geometry,
          dominantAngleDeg,
          toleranceCm: p.toleranceCm,
          enabled: true,
        });
        if (!r.target) continue;
        const fix = { x: r.point.x - point.x, y: r.point.y - point.y };
        const d = Math.hypot(fix.x, fix.y);
        const rank = r.target.kind === 'endpoint' ? 0 : 1; // a join beats a T-attachment, whatever the distances
        if (!best || rank < best.rank || (rank === best.rank && d < best.d)) best = { fix, d, snap: r.target, rank };
      }
      if (best) return { delta: { x: delta.x + best.fix.x, y: delta.y + best.fix.y }, snap: best.snap, detach: false };
      if (globalStore.getState().settings.grid) {
        const at = gridPoint({ x: primary.a.x + delta.x, y: primary.a.y + delta.y });
        return { delta: { x: at.x - primary.a.x, y: at.y - primary.a.y }, snap: null, detach: false };
      }
      return { delta, snap: null, detach: false };
    };
    apply = (d, delta) => {
      outcome.report = moveWalls(d, ids, delta);
    };
  }

  store.getState().beginGesture({ kind, label, subjectIds });
  return {
    move(p) {
      const { delta, snap, detach } = compute(p);
      store.getState().updateGesture((d) => apply(d, delta, detach), { snap, sourceView: p.sourceView });
    },
    commit() {
      outcome.report = null;
      store.getState().commitGesture();
      announceReport(store, outcome.report);
    },
    cancel() {
      store.getState().cancelGesture();
    },
  };
}
