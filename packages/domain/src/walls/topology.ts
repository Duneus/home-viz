import { notImplemented } from '../model/errors';
import type { Id, Vec2, Wall } from '../model/types';

export type WallEnd = 'a' | 'b';
export interface EndRef {
  wallId: Id;
  end: WallEnd;
}
export type EndJoin =
  | { kind: 'free' }
  | { kind: 'node'; nodeId: string } // L/X: >= 2 endpoints coincide (<= 0.5 cm)
  | {
      kind: 'tee';
      hostWallId: Id;
      sOnHostCm: number; // endpoint on host centre-line interior (<= 0.5 cm)
      approach: 'left' | 'right'; // which side of the host the wall comes from
    };
export interface WallNode {
  id: string;
  point: Vec2;
  members: EndRef[];
} // members.length >= 2; point = coordinates of the first member (members sorted by wallId, then end)
export interface WallTopology {
  nodes: Record<string, WallNode>;
  ends: Record<Id, { a: EndJoin; b: EndJoin }>;
  teesOnHost: Record<Id, EndRef[]>; // host wallId -> attached endpoints
}

export const buildTopology: (walls: Record<Id, Wall>) => WallTopology = () => notImplemented('buildTopology', 'WP-01');
