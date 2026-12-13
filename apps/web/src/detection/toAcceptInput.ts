import type { DetectionResult } from '@hvm/detection';
import { type AcceptInput, type Id, OPENING_DEFAULTS, type Opening } from '@hvm/domain';

/** Length-weighted median: the thickness below which half of the total wall LENGTH lies. */
/** The drawing angle in whole degrees, modulo 90: an axis-aligned plan measured as 89.9 degrees is 0, not "89.9". */
export const wholeDegrees = (deg: number): number => Math.round(deg) % 90;

export function lengthWeightedMedian(items: readonly { value: number; weight: number }[]): number | null {
  const sorted = items.filter((i) => i.weight > 0 && Number.isFinite(i.value)).sort((p, q) => p.value - q.value);
  const total = sorted.reduce((sum, i) => sum + i.weight, 0);
  if (sorted.length === 0 || !(total > 0)) return null;
  let run = 0;
  for (const item of sorted) {
    run += item.weight;
    if (run >= total / 2) return item.value;
  }
  return sorted[sorted.length - 1]?.value ?? null;
}

/**
 * Maps the (re-filtered) proposal to the domain op input: allocates wall/opening ids, remaps opening wallIds and
 * computes the LENGTH-WEIGHTED MEDIAN thickness (not stats.typicalThicknessCm, which is a mode). An opening whose
 * wall is not in the proposal is left out.
 */
export function toAcceptInput(
  proposal: Omit<DetectionResult, 'mask'>,
  ids: { runId: Id | null; newId: () => Id },
): AcceptInput {
  const wallIds = new Map<string, Id>();
  const walls = proposal.walls.map((w) => {
    const id = ids.newId();
    wallIds.set(w.tempId, id);
    return { id, a: { ...w.a }, b: { ...w.b }, thicknessCm: w.thicknessCm, confidence: w.confidence };
  });

  const openings: Opening[] = [];
  for (const o of proposal.openings) {
    const wallId = wallIds.get(o.wallTempId);
    if (wallId === undefined) continue;
    const type = o.guessedType;
    openings.push({
      id: ids.newId(),
      wallId,
      type,
      status: 'suggested',
      offsetCm: o.offsetCm,
      widthCm: o.widthCm,
      heightCm: OPENING_DEFAULTS[type].heightCm,
      sillCm: OPENING_DEFAULTS[type].sillCm,
      hinge: 'start',
      swing: 'left',
      guessedType: o.guessedType,
    });
  }

  const median = lengthWeightedMedian(
    proposal.walls.map((w) => ({ value: w.thicknessCm, weight: Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) })),
  );
  return {
    runId: ids.runId,
    walls,
    openings,
    medianThicknessCm: median ?? proposal.stats.typicalThicknessCm,
    dominantAngleDeg: wholeDegrees(proposal.stats.dominantAngleDeg),
  };
}
