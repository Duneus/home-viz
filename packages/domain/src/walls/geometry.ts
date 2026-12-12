import { notImplemented } from '../model/errors';
import type { Id, Opening, OpeningType, Vec2, Wall } from '../model/types';
import type { WallTopology } from './topology';

export interface FaceSegment {
  wallId: Id;
  kind: 'left' | 'right' | 'capA' | 'capB'; // caps only at free ends (join caps are internal, not faces)
  p: Vec2;
  q: Vec2; // world cm
  normal: Vec2; // unit, pointing out of the solid
  zMinCm: number;
  zMaxCm: number; // vertical extent of material along this segment
  openingId: Id | null; // non-null on sub-segments running along a confirmed opening
}
/** Convex prism: collisions (R-47), walk mode (R-57). */
export interface Blocker {
  wallId: Id;
  polygon: Vec2[]; // convex, positive signed area in plan coords
  zMinCm: number;
  zMaxCm: number;
  openingId: Id | null; // sill/lintel prisms of an opening
}
export interface OpeningCut {
  openingId: Id;
  status: 'suggested' | 'confirmed';
  type: OpeningType;
  s0Cm: number;
  s1Cm: number; // clamped centre-line interval measured from wall.a
  quad: [Vec2, Vec2, Vec2, Vec2]; // left(s0), left(s1), right(s1), right(s0) - full thickness
  sillCm: number;
  topCm: number; // topCm = min(sill + height, wall height)
}
export interface WallSolid {
  wallId: Id;
  lengthCm: number;
  dir: Vec2; // unit a->b
  leftNormal: Vec2; // (dir.y, -dir.x): visual left on screen
  outline: Vec2[]; // full plan polygon with caps; openings ignored
  pieces: Vec2[][]; // outline minus CONFIRMED opening quads, ordered a->b
  cuts: OpeningCut[]; // confirmed + suggested, sorted by s0
  faces: FaceSegment[];
  blockers: Blocker[];
  clearStartCm: number; // largest joined/hosting half-thickness at a (0 if free)
  clearEndCm: number; // lengthCm - (same at b)
  clearLengthCm: number; // clearEnd - clearStart (>= 0)
  degenerate: boolean; // caps consume the band (very short wall): pieces = blockers = faces = []
}
export interface WallGeometry {
  topology: WallTopology;
  solids: Record<Id, WallSolid>;
  faces: FaceSegment[]; // all solids, flattened
  blockers: Blocker[];
  bounds: { min: Vec2; max: Vec2 } | null; // of all outlines
}

/** THE shared function (§2.1b). O(n^2) joins are fine for <= 500 walls (< 2 ms). */
export const computeWallGeometry: (walls: Record<Id, Wall>, openings: Record<Id, Opening>) => WallGeometry = () =>
  notImplemented('computeWallGeometry', 'WP-01');
