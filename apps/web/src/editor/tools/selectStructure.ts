import type { RenderContext } from '../../plan2d/types';
import type { SelectDelegate } from './types';

/**
 * WP-20: Select behaviour in Plan setup: walls, openings, endpoint/opening handles, marquee. Owns the wallDrag and
 * openingDrag gestures.
 */
export const selectStructure: SelectDelegate = {
  cursor: () => 'default',
  hint: () => '',
};

/** Draws the handles of the selected walls/openings (called by layers/handles.ts). */
export function drawStructureHandles(_rc: RenderContext): void {
  // WP-20: scaffold, draws nothing yet
}
