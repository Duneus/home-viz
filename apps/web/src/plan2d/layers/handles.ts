import { drawItemHandles } from '../../editor/tools/selectItems';
import { drawStructureHandles } from '../../editor/tools/selectStructure';
import type { Layer } from '../types';

/**
 * Handles (framework): the step decides who draws. Structure handles (wall endpoints, opening ends) come from the
 * selectStructure helper, item handles (rotation) from selectItems. `drawHandleDot` and the HANDLE_* constants of
 * `plan2d/hit.ts` keep drawing and hit testing in step.
 */
export const handlesLayer: Layer = {
  id: 'handles',
  target: 'scene',
  draw(rc) {
    if (rc.input.step === 'setup') drawStructureHandles(rc);
    else drawItemHandles(rc);
  },
};
