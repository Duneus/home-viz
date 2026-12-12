import { DomainError } from '../model/errors';
import { OPENING_HEIGHT_RANGE, OPENING_SILL_RANGE } from '../model/limits';
import type { Id, Opening, ProjectDoc } from '../model/types';
import { MIN_OPENING_GAP_CM, MIN_OPENING_WIDTH_CM } from '../walls/constants';
import { emptyReport, requireInRange } from '../walls/edit';
import { fitOpening } from '../walls/openingFit';
import { clearSpanOf } from '../walls/query';
import type { StructureReport } from './walls';

export type OpeningPatch = Partial<
  Pick<Opening, 'offsetCm' | 'widthCm' | 'heightCm' | 'sillCm' | 'type' | 'status' | 'hinge' | 'swing'>
>;

const TYPES: readonly Opening['type'][] = ['door', 'window', 'passage'];
const STATUSES: readonly Opening['status'][] = ['suggested', 'confirmed'];
const HINGES: readonly Opening['hinge'][] = ['start', 'end'];
const SWINGS: readonly Opening['swing'][] = ['left', 'right'];

function requireOneOf<T>(value: T, allowed: readonly T[], what: string): void {
  if (!allowed.includes(value)) throw new DomainError('INVALID_ARGUMENT', `${what} is not valid`);
}

/** Throws INVALID_ARGUMENT unless the fields present in `o` would pass the opening schema. */
export function validateOpeningFields(o: OpeningPatch): void {
  if (o.offsetCm !== undefined && !Number.isFinite(o.offsetCm)) throw new DomainError('INVALID_ARGUMENT', 'offsetCm');
  if (o.widthCm !== undefined && !(Number.isFinite(o.widthCm) && o.widthCm > 0)) {
    throw new DomainError('INVALID_ARGUMENT', 'widthCm must be positive');
  }
  if (o.heightCm !== undefined) requireInRange(o.heightCm, OPENING_HEIGHT_RANGE, 'heightCm');
  if (o.sillCm !== undefined) requireInRange(o.sillCm, OPENING_SILL_RANGE, 'sillCm');
  if (o.type !== undefined) requireOneOf(o.type, TYPES, 'type');
  if (o.status !== undefined) requireOneOf(o.status, STATUSES, 'status');
  if (o.hinge !== undefined) requireOneOf(o.hinge, HINGES, 'hinge');
  if (o.swing !== undefined) requireOneOf(o.swing, SWINGS, 'swing');
}

/** Validates a whole opening (every field, the wall excepted). */
export function validateNewOpening(o: Opening): void {
  validateOpeningFields(o);
  for (const key of ['offsetCm', 'widthCm', 'heightCm', 'sillCm', 'type', 'status', 'hinge', 'swing'] as const) {
    if (o[key] === undefined) throw new DomainError('INVALID_ARGUMENT', `${key} is missing`);
  }
  if (o.guessedType !== null && o.guessedType !== 'door' && o.guessedType !== 'window') {
    throw new DomainError('INVALID_ARGUMENT', 'guessedType');
  }
}

const othersOnWall = (doc: ProjectDoc, wallId: Id, exceptId: Id): Opening[] =>
  Object.values(doc.openings).filter((p) => p.wallId === wallId && p.id !== exceptId);

/** Free intervals of a wall: the clear span minus every neighbour widened by the minimum gap (R-24). */
function freeIntervals(span: { startCm: number; endCm: number }, others: readonly Opening[]): [number, number][] {
  const taken: [number, number][] = others
    .map((p): [number, number] => [
      p.offsetCm - p.widthCm / 2 - MIN_OPENING_GAP_CM,
      p.offsetCm + p.widthCm / 2 + MIN_OPENING_GAP_CM,
    ])
    .sort((p, q) => p[0] - q[0]);
  const free: [number, number][] = [];
  let cursor = span.startCm;
  for (const [t0, t1] of taken) {
    if (t0 > cursor) free.push([cursor, Math.min(t0, span.endCm)]);
    cursor = Math.max(cursor, t1);
  }
  if (cursor < span.endCm) free.push([cursor, span.endCm]);
  return free.filter(([f0, f1]) => f1 > f0);
}

/**
 * Placement fit (R-24): the opening SLIDES into the free span nearest to its requested centre (the one containing it,
 * else the nearest) so that it keeps its full width, and shrinks only when that span is narrower than the width.
 * Spans too narrow to hold min(width, MIN_OPENING_WIDTH_CM) do not count; null when no span is left.
 */
export function slideFitOpening(
  o: Opening,
  span: { startCm: number; endCm: number },
  others: readonly Opening[],
): { offsetCm: number; widthCm: number } | null {
  const needed = Math.min(o.widthCm, MIN_OPENING_WIDTH_CM);
  const distance = ([f0, f1]: [number, number]) => (o.offsetCm < f0 ? f0 - o.offsetCm : Math.max(0, o.offsetCm - f1));
  let best: [number, number] | undefined;
  for (const interval of freeIntervals(span, others)) {
    if (interval[1] - interval[0] < needed) continue;
    if (!best || distance(interval) < distance(best)) best = interval;
  }
  if (!best) return null;
  const [f0, f1] = best;
  if (f1 - f0 <= o.widthCm) return { offsetCm: (f0 + f1) / 2, widthCm: f1 - f0 };
  const half = o.widthCm / 2;
  return { offsetCm: Math.min(f1 - half, Math.max(f0 + half, o.offsetCm)), widthCm: o.widthCm };
}

/**
 * Fits and writes an opening; false (nothing written) when it cannot fit at >= MIN_OPENING_WIDTH_CM. `slide` selects
 * the placement rule (slide, then shrink) over the shrink-only one. The opening and its wall must be validated.
 */
export function tryPlaceOpening(doc: ProjectDoc, opening: Opening, slide = false): boolean {
  const span = clearSpanOf(doc.walls, opening.wallId);
  const others = othersOnWall(doc, opening.wallId, opening.id);
  const fit = slide ? slideFitOpening(opening, span, others) : fitOpening(opening, span, others);
  if (!fit) return false;
  doc.openings[opening.id] = { ...opening, offsetCm: fit.offsetCm, widthCm: fit.widthCm };
  return true;
}

/**
 * Places an opening (R-24): slid into the free span nearest to the requested centre so it keeps its width, shrunk only
 * when that span is narrower, >= 5 cm from neighbours. DomainError('NO_ROOM') when no free span holds >= 30 cm. The
 * opening keeps the caller's id; its offset and width may come back changed.
 */
export function placeOpening(doc: ProjectDoc, opening: Opening): StructureReport {
  if (!(opening.wallId in doc.walls)) throw new DomainError('NOT_FOUND', `wall ${opening.wallId}`);
  if (opening.id in doc.openings) throw new DomainError('INVALID_ARGUMENT', `opening id ${opening.id} is in use`);
  validateNewOpening(opening);
  if (!tryPlaceOpening(doc, opening, true)) throw new DomainError('NO_ROOM', 'the opening does not fit on this wall');
  return emptyReport();
}

/**
 * Edits one opening. Confirming a suggestion is `{ status: 'confirmed', type }`; the op writes exactly the fields
 * given (callers that switch the type also pass the new heightCm / sillCm, see OPENING_DEFAULTS). A change of offset
 * or width is fitted into the clear span with the 5 cm gaps; NO_ROOM when nothing >= 30 cm is left.
 */
export function updateOpening(doc: ProjectDoc, id: Id, patch: OpeningPatch): StructureReport {
  const opening = doc.openings[id];
  if (!opening) throw new DomainError('NOT_FOUND', `opening ${id}`);
  validateOpeningFields(patch);
  const next: Opening = { ...opening };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) (next as unknown as Record<string, unknown>)[key] = value;
  }
  if (patch.offsetCm !== undefined || patch.widthCm !== undefined) {
    const fit = fitOpening(next, clearSpanOf(doc.walls, next.wallId), othersOnWall(doc, next.wallId, id));
    if (!fit) throw new DomainError('NO_ROOM', 'the opening does not fit on this wall');
    next.offsetCm = fit.offsetCm;
    next.widthCm = fit.widthCm;
  }
  for (const key of ['offsetCm', 'widthCm', 'heightCm', 'sillCm', 'type', 'status', 'hinge', 'swing'] as const) {
    if (opening[key] !== next[key]) (opening as unknown as Record<string, unknown>)[key] = next[key];
  }
  return emptyReport();
}
