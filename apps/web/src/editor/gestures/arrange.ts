import {
  aabbOfPoints,
  buildCollisionWorld,
  type Clearance,
  checkPlacements,
  type DoorSwing,
  doorSwing,
  footprintCorners,
  type Id,
  type ItemSnapResult,
  measureClearances,
  type Placement,
  type Pose,
  snapItem,
  snapToleranceCm,
  type Warning,
  wallGeometryCached,
} from '@hvm/domain';
import { globalStore } from '../../store/globalStore';
import type { AppStoreApi } from '../../store/store';

/** R-42: the snap tolerance is this many screen pixels, converted to cm and clamped. */
export const SNAP_TOLERANCE_PX = 10;
/** R-44: the grid. */
export const GRID_CM = 5;

/** Keeps float noise out of the document while leaving a flush contact flush. */
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

export interface ArrangeOptions {
  /** Snap tolerance in cm (R-42); `snapTolerance` converts screen pixels. */
  toleranceCm: number;
  /** Alt: no snapping at all. */
  alt: boolean;
  /** false: feedback only (rotation drags keep the angle they were given). */
  snap: boolean;
}

export interface ArrangeResult {
  /** The poses to commit: the proposed ones, moved by the snap. */
  poses: Record<Id, Pose>;
  snap: ItemSnapResult | null;
  clearances: Clearance[];
  warnings: Warning[];
}

export interface ArrangeSession {
  evaluate(proposed: Readonly<Record<Id, Pose>>, options: ArrangeOptions): ArrangeResult;
}

/** `tolerance` for a pointer: R-42 in screen pixels (10), clamped to [2, 30] cm. */
export function snapTolerance(cmPerScreenPx: number): number {
  return snapToleranceCm(SNAP_TOLERANCE_PX, cmPerScreenPx);
}

const angleDiff = (a: number, b: number): number => {
  const d = (((a - b) % 360) + 540) % 360;
  return Math.abs(d - 180);
};

/**
 * The static part of an item gesture (A§7.3): built once when the gesture starts, from the committed document, with
 * the dragged items left out of the collision world. `evaluate` then runs snapItem -> checkPlacements ->
 * measureClearances per frame from the proposed (unsnapped) poses, so a snap never sticks.
 *
 * Snapping follows the first subject. A single item may also turn (rotate to parallel); a group only moves, and only
 * when the lead item's snap leaves its angle alone.
 */
export function beginArrangeSession(store: AppStoreApi, subjects: readonly Placement[]): ArrangeSession {
  const doc = store.getState().doc;
  const geometry = wallGeometryCached(doc.walls, doc.openings);
  const subjectIds = new Set(subjects.map((p) => p.id));
  const layoutPlacements = Object.values(doc.placements).filter((p) => p.layoutId === subjects[0]?.layoutId);
  const doors: DoorSwing[] = [];
  for (const opening of Object.values(doc.openings)) {
    if (opening.type !== 'door' || opening.status !== 'confirmed') continue;
    const wall = doc.walls[opening.wallId];
    if (wall && geometry.solids[wall.id]) doors.push(doorSwing(geometry, wall, opening));
  }
  const world = buildCollisionWorld({ geometry, doors, placements: layoutPlacements, exclude: subjectIds });
  const others = layoutPlacements
    .filter((p) => !subjectIds.has(p.id))
    .map((p) => ({ id: p.id, box: p, pose: { xCm: p.xCm, yCm: p.yCm, rotationDeg: p.rotationDeg } }));
  const lead = subjects[0];

  const asPlacement = (p: Placement, pose: Pose): Placement => ({ ...p, ...pose });

  return {
    evaluate(proposed, options) {
      const poses: Record<Id, Pose> = { ...proposed };
      let snap: ItemSnapResult | null = null;
      const leadPose = lead ? proposed[lead.id] : undefined;
      if (options.snap && lead && leadPose) {
        const settings = globalStore.getState().settings;
        const result = snapItem({
          box: lead,
          pose: leadPose,
          faces: geometry.faces,
          others,
          toleranceCm: options.toleranceCm,
          gridCm: settings.grid ? GRID_CM : null,
          enabled: !options.alt && settings.snapping,
        });
        const single = subjects.length === 1;
        const turned = angleDiff(result.pose.rotationDeg, leadPose.rotationDeg) > 0.01;
        if ((result.snapped.length > 0 || result.grid) && (single || !turned)) {
          const dx = result.pose.xCm - leadPose.xCm;
          const dy = result.pose.yCm - leadPose.yCm;
          for (const p of subjects) {
            const at = proposed[p.id];
            if (!at) continue;
            poses[p.id] = single
              ? { xCm: round3(result.pose.xCm), yCm: round3(result.pose.yCm), rotationDeg: result.pose.rotationDeg }
              : { xCm: round3(at.xCm + dx), yCm: round3(at.yCm + dy), rotationDeg: at.rotationDeg };
          }
          snap = { ...result, pose: poses[lead.id] ?? result.pose };
        }
      }

      const placed = subjects.map((p) => asPlacement(p, poses[p.id] ?? p));
      return {
        poses,
        snap,
        warnings: checkPlacements(world, placed),
        clearances: clearancesOf(placed, geometry.faces),
      };
    },
  };
}

/** R-51: one item's four rays; for a group, the rays of its bounding box (axis aligned, about its centre). */
function clearancesOf(placed: readonly Placement[], faces: Parameters<typeof measureClearances>[2]): Clearance[] {
  const first = placed[0];
  if (!first) return [];
  if (placed.length === 1) return measureClearances(first, first, faces);
  const box = aabbOfPoints(placed.flatMap((p) => footprintCorners(p, p)));
  const bottom = Math.min(...placed.map((p) => p.elevationCm));
  const top = Math.max(...placed.map((p) => p.elevationCm + p.heightCm));
  return measureClearances(
    {
      widthCm: box.max.x - box.min.x,
      depthCm: box.max.y - box.min.y,
      heightCm: top - bottom,
      elevationCm: bottom,
    },
    { xCm: (box.min.x + box.max.x) / 2, yCm: (box.min.y + box.max.y) / 2, rotationDeg: 0 },
    faces,
  );
}
