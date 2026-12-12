import type { DetectedWall, DetectionResult, SuggestedOpening, WorkToWorld } from '../types';
import { dist, dot, len, sub } from './geom';
import type { JoinedEnds } from './join';
import type { GapPx } from './merge';
import type { RawSegment } from './segments';

/**
 * Work px -> world cm: world = p * cmPerWorkPx + originCm. A gap becomes offsetCm = projection of its midpoint onto
 * the final segment (distance from `a` to the opening centre), widthCm = |p1 - p0|. Gaps whose segment is gone or
 * whose width collapsed are skipped.
 */
export function toWorld(args: {
  segments: RawSegment[];
  joinedEnds: JoinedEnds;
  confidence: Map<number, number>;
  gaps: GapPx[];
  map: WorkToWorld;
}): Pick<DetectionResult, 'walls' | 'openings'> {
  const { map } = args;
  const k = map.cmPerWorkPx;
  const tempIdOf = new Map<number, string>();
  const walls: DetectedWall[] = args.segments.map((s, i) => {
    const tempId = `w${i}`;
    tempIdOf.set(s.id, tempId);
    const joined = args.joinedEnds.get(s.id) ?? { a: false, b: false };
    return {
      tempId,
      a: { x: s.a.x * k + map.originCm.x, y: s.a.y * k + map.originCm.y },
      b: { x: s.b.x * k + map.originCm.x, y: s.b.y * k + map.originCm.y },
      thicknessCm: s.thicknessPx * k,
      confidence: args.confidence.get(s.id) ?? 0,
      danglingA: !joined.a,
      danglingB: !joined.b,
    };
  });

  const bySeg = new Map(args.segments.map((s) => [s.id, s]));
  const openings: SuggestedOpening[] = [];
  for (const g of args.gaps) {
    const s = bySeg.get(g.segId);
    const wallTempId = tempIdOf.get(g.segId);
    if (!s || !wallTempId) continue;
    const width = dist(g.p0, g.p1) * k;
    if (!(width > 0)) continue;
    const ab = sub(s.b, s.a);
    const l = len(ab);
    const m = { x: (g.p0.x + g.p1.x) / 2, y: (g.p0.y + g.p1.y) / 2 };
    const t = l > 0 ? Math.max(0, Math.min(l, dot(sub(m, s.a), ab) / l)) : 0;
    openings.push({
      tempId: `o${openings.length}`,
      wallTempId,
      offsetCm: t * k,
      widthCm: width,
      guessedType: g.guessedType,
    });
  }
  return { walls, openings };
}
