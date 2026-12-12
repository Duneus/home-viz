import { type Id, OPENING_DEFAULTS, type Opening, type OpeningType, updateOpening } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import { dismissOpenings, pushUndoToast, runStructureOp } from './structure';
import type { ActionRun } from './types';

/** A suggested gap wider than this is an open passage, not a door (final review: "Confirm all suggestions"). */
export const PASSAGE_ABOVE_CM = 120;

/** What "Confirm all" makes of a suggestion: the image evidence (`guessedType`), but a wide door-guess is a passage. */
export function confirmTypeOf(o: Pick<Opening, 'guessedType' | 'widthCm'>): OpeningType {
  if (o.guessedType === 'window') return 'window';
  return o.widthCm > PASSAGE_ABOVE_CM ? 'passage' : 'door';
}

export const suggestedOpenings = (store: AppStoreApi): Opening[] =>
  Object.values(store.getState().doc.openings).filter((o) => o.status === 'suggested');

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Confirms every suggested opening in ONE undo step, each as its guessed type (passage for gaps over about 120 cm),
 * with the height and sill of that type (`updateOpening` writes only the fields it is given). Returns how many.
 */
export function confirmAllSuggestions(store: AppStoreApi): number {
  const suggestions = suggestedOpenings(store);
  if (suggestions.length === 0) return 0;
  const types = new Map<Id, OpeningType>(suggestions.map((o) => [o.id, confirmTypeOf(o)]));
  const done = runStructureOp(store, 'Confirm all suggestions', (d) => {
    for (const [id, type] of types) {
      if (!(id in d.openings)) continue;
      const defaults = OPENING_DEFAULTS[type];
      updateOpening(d, id, { type, heightCm: defaults.heightCm, sillCm: defaults.sillCm, status: 'confirmed' });
    }
  });
  if (!done) return 0;
  const count = (t: OpeningType) => [...types.values()].filter((x) => x === t).length;
  const parts = [
    count('door') > 0 ? plural(count('door'), 'door', 'doors') : null,
    count('window') > 0 ? plural(count('window'), 'window', 'windows') : null,
    count('passage') > 0 ? plural(count('passage'), 'passage', 'passages') : null,
  ].filter(Boolean);
  pushUndoToast(store, `Confirmed ${parts.join(', ')}. Click an opening to change its type.`);
  return types.size;
}

/** Deletes every suggested opening in one undo step (R-21 dismiss, for all of them). */
export function dismissAllSuggestions(store: AppStoreApi): number {
  const ids = suggestedOpenings(store).map((o) => o.id);
  if (ids.length === 0) return 0;
  return dismissOpenings(store, ids) ? ids.length : 0;
}

/** The "Detect walls" button: opens the detection dialog (the plan view hosts it, so a 3D-only view becomes split). */
export const detectionActions = {
  detectWalls: ({ store }) => {
    const s = store.getState();
    if (s.view.viewMode === '3d') s.setViewMode('split');
    s.setTool('select');
    s.setDetectionUi({ dialogOpen: true });
  },
} as const satisfies Record<string, ActionRun>;
