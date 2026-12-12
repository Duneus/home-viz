import type { Calibration } from '@hvm/domain';
import type { AppState, ToolId } from '../store/store';
import type { ActionId } from './actions/types';

/** `reason` is the tooltip text when disabled (R-14). */
export interface Availability {
  enabled: boolean;
  reason: string | null;
}

/** Everything R-14, R-27 and the step rules depend on. */
export interface AvailabilityInput {
  calibration: Calibration | null;
  hasPlan: boolean;
  step: 'setup' | 'furnish';
  wallCount: number;
}

export const SET_SCALE_FIRST = 'Set the scale first';
const IMPORT_PLAN_FIRST = 'Import a plan first';
const SETUP_ONLY = 'Available in Plan setup';
const DRAW_WALL_FIRST = 'Draw a wall first';

const ENABLED: Availability = Object.freeze({ enabled: true, reason: null });
const disabledCache = new Map<string, Availability>();
/** Interned, so React selectors that return an availability stay referentially stable. */
function disabled(reason: string): Availability {
  let a = disabledCache.get(reason);
  if (!a) {
    a = Object.freeze({ enabled: false, reason });
    disabledCache.set(reason, a);
  }
  return a;
}

let lastInput: { calibration: Calibration | null; plan: AppState['plan']; step: string; walls: object } | null = null;
let lastResult: AvailabilityInput | null = null;

/** Memoized on the identity of its inputs, so it can be used inside a store selector. */
export function availabilityInput(s: AppState): AvailabilityInput {
  const key = { calibration: s.doc.calibration, plan: s.plan, step: s.view.step, walls: s.doc.walls };
  if (
    lastInput &&
    lastResult &&
    lastInput.calibration === key.calibration &&
    lastInput.plan === key.plan &&
    lastInput.step === key.step &&
    lastInput.walls === key.walls
  ) {
    return lastResult;
  }
  lastInput = key;
  lastResult = {
    calibration: key.calibration,
    hasPlan: key.plan !== null,
    step: key.step,
    wallCount: Object.keys(key.walls).length,
  };
  return lastResult;
}

/** R-14: before the first calibration only Calibrate and Pan (and Select, which has nothing to select) work. */
function needsScale(i: AvailabilityInput): Availability | null {
  if (i.calibration) return null;
  return disabled(i.hasPlan ? SET_SCALE_FIRST : IMPORT_PLAN_FIRST);
}

/** Pure. The toolbar, shortcuts and menus all consult it. */
export function toolAvailability(i: AvailabilityInput, tool: ToolId): Availability {
  switch (tool) {
    case 'select':
    case 'pan':
      return ENABLED;
    case 'calibrate':
      if (!i.hasPlan) return disabled(IMPORT_PLAN_FIRST);
      return i.step === 'setup' ? ENABLED : disabled(SETUP_ONLY);
    case 'measure':
      return needsScale(i) ?? ENABLED;
    case 'wall':
    case 'detect-region':
    case 'eyedropper':
      return needsScale(i) ?? (i.step === 'setup' ? ENABLED : disabled(SETUP_ONLY));
    case 'door':
    case 'window':
      return (
        needsScale(i) ??
        (i.step !== 'setup' ? disabled(SETUP_ONLY) : i.wallCount === 0 ? disabled(DRAW_WALL_FIRST) : ENABLED)
      );
  }
}

/** The Furnish step needs the scale (R-14); Plan setup is always reachable. */
export function stepAvailability(i: AvailabilityInput, step: 'setup' | 'furnish'): Availability {
  return step === 'setup' ? ENABLED : (needsScale(i) ?? ENABLED);
}

const TOOL_OF_ACTION: Partial<Record<ActionId, ToolId>> = {
  toolSelect: 'select',
  toolPan: 'pan',
  toolCalibrate: 'calibrate',
  toolWall: 'wall',
  toolDoor: 'door',
  toolWindow: 'window',
  toolMeasure: 'measure',
};

export function actionAvailability(i: AvailabilityInput, action: ActionId): Availability {
  const tool = TOOL_OF_ACTION[action];
  if (tool) return toolAvailability(i, tool);
  switch (action) {
    case 'flipSwing':
    case 'flipHinge':
      return i.step === 'setup' ? ENABLED : disabled(SETUP_ONLY);
    case 'detectWalls':
      return needsScale(i) ?? (i.step === 'setup' ? ENABLED : disabled(SETUP_ONLY));
    case 'toggleWalk':
      return needsScale(i) ?? ENABLED;
    case 'importPlan':
      // A wrong upload can be replaced until the scale is set; after that everything is anchored to the plan.
      return i.hasPlan && i.calibration ? disabled('The scale is set, so the plan can no longer be replaced') : ENABLED;
    case 'recalibrate':
      if (!i.hasPlan) return disabled(IMPORT_PLAN_FIRST);
      return i.calibration ? ENABLED : disabled('Calibrate first');
    default:
      return ENABLED;
  }
}
