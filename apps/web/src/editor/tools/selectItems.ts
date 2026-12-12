import type { RenderContext } from '../../plan2d/types';
import type { SelectDelegate } from './types';

/** WP-30: Select behaviour in Furnish: items, rotation handle, marquee. Owns the itemDrag and itemRotate gestures. */
export const selectItems: SelectDelegate = {
  cursor: () => 'default',
  hint: () => '',
};

/** Draws the rotation handle and outlines of the selected items (called by layers/handles.ts). */
export function drawItemHandles(_rc: RenderContext): void {
  // WP-30: scaffold, draws nothing yet
}
