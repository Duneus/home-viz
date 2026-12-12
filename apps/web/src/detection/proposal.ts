import { type DetectionResult, filterAgainstExisting } from '@hvm/detection';
import {
  computeWallGeometry,
  type DetectionParams,
  type Id,
  OPENING_DEFAULTS,
  type Opening,
  type ProjectDoc,
  type Wall,
  type WallGeometry,
} from '@hvm/domain';
import type { DetectionProposal } from '../store/store';

export type ProposalResult = Omit<DetectionResult, 'mask'>;

/** R-17: walls below this confidence are drawn orange dashed. */
export const LOW_CONFIDENCE = 0.5;

export const isLowConfidence = (confidence: number): boolean => confidence < LOW_CONFIDENCE;

/**
 * The wall geometry of a proposal (A§7.10), through the same shared function as the document so the overlay has the
 * true joined outlines. Walls and openings use their temp ids; suggested openings are not holes, only cuts to outline.
 */
export function proposalGeometry(result: ProposalResult, wallHeightCm: number): WallGeometry {
  const walls: Record<Id, Wall> = {};
  for (const w of result.walls) {
    walls[w.tempId] = {
      id: w.tempId,
      a: w.a,
      b: w.b,
      thicknessCm: w.thicknessCm,
      heightCm: wallHeightCm,
      source: 'auto',
      confidence: w.confidence,
      detectionRunId: null,
    };
  }
  const openings: Record<Id, Opening> = {};
  for (const o of result.openings) {
    if (!(o.wallTempId in walls)) continue;
    const defaults = OPENING_DEFAULTS[o.guessedType];
    openings[o.tempId] = {
      id: o.tempId,
      wallId: o.wallTempId,
      type: o.guessedType,
      status: 'suggested',
      offsetCm: o.offsetCm,
      widthCm: o.widthCm,
      heightCm: defaults.heightCm,
      sillCm: defaults.sillCm,
      hinge: 'start',
      swing: 'left',
      guessedType: o.guessedType,
    };
  }
  return computeWallGeometry(walls, openings);
}

/** R-20 on the main thread (A§7.10): drops what existing walls already cover and joins the rest to them. */
export function refilterAgainst(raw: ProposalResult, doc: Pick<ProjectDoc, 'walls' | 'openings'>): ProposalResult {
  const filtered = filterAgainstExisting(
    { ...raw, mask: null },
    { walls: Object.values(doc.walls), openings: Object.values(doc.openings) },
  );
  const { mask: _mask, ...rest } = filtered;
  return rest;
}

export function buildProposal(args: {
  result: ProposalResult;
  params: DetectionParams;
  maskPreview: DetectionProposal['maskPreview'];
  calibrationAtRun: DetectionProposal['calibrationAtRun'];
  wallHeightCm: number;
}): DetectionProposal {
  return {
    runId: null,
    params: args.params,
    result: args.result,
    maskPreview: args.maskPreview,
    geometry: proposalGeometry(args.result, args.wallHeightCm),
    calibrationAtRun: args.calibrationAtRun,
    shownAnyway: false,
  };
}

/** What the review shows and what the proposal layer draws: a failed run is hidden until "Show anyway". */
export const isProposalVisible = (p: DetectionProposal): boolean => p.result.outcome !== 'failed' || p.shownAnyway;

export interface ProposalCounts {
  walls: number;
  openings: number;
  lowConfidence: number;
  /** Wall ends flagged as loose (red dots). */
  danglingEnds: number;
}

export function countProposal(result: ProposalResult): ProposalCounts {
  let lowConfidence = 0;
  let danglingEnds = 0;
  for (const w of result.walls) {
    if (isLowConfidence(w.confidence)) lowConfidence++;
    if (w.danglingA) danglingEnds++;
    if (w.danglingB) danglingEnds++;
  }
  return { walls: result.walls.length, openings: result.openings.length, lowConfidence, danglingEnds };
}

/** Walls added by detection that it was unsure about, least certain first: the post-accept review list (R-17). */
export function lowConfidenceWalls(doc: Pick<ProjectDoc, 'walls'>): Wall[] {
  return Object.values(doc.walls)
    .filter((w) => w.source === 'auto' && w.confidence !== null && isLowConfidence(w.confidence))
    .sort((p, q) => (p.confidence ?? 0) - (q.confidence ?? 0) || (p.id < q.id ? -1 : 1));
}
