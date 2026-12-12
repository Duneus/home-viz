import { type Calibration, notImplemented } from '@hvm/domain';
import type { AppState, ToolId } from '../store/store';
import type { ActionId } from './actions/types';

const WP = 'WP-10a';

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

export const availabilityInput: (s: AppState) => AvailabilityInput = () => notImplemented('availabilityInput', WP);
/** Pure. The toolbar, shortcuts and menus all consult it. */
export const toolAvailability: (i: AvailabilityInput, tool: ToolId) => Availability = () =>
  notImplemented('toolAvailability', WP);
export const actionAvailability: (i: AvailabilityInput, action: ActionId) => Availability = () =>
  notImplemented('actionAvailability', WP);
