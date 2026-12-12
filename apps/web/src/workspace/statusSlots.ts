import type { ComponentType } from 'react';
import { CursorSlot } from './slots/CursorSlot';
import { ScaleSlot } from './slots/ScaleSlot';
import { SnapSlot } from './slots/SnapSlot';
import { WarningCountSlot } from './slots/warningCount';
import { ZoomSlot } from './slots/ZoomSlot';

export interface StatusSlot {
  id: 'cursor' | 'scale' | 'zoom' | 'snap' | 'warnings';
  align: 'left' | 'right';
  Component: ComponentType;
}

/** Status bar, left to right (plan §5.2). Created complete by WP-00; owners fill the slot components. */
export const STATUS_SLOTS: readonly StatusSlot[] = [
  { id: 'cursor', align: 'left', Component: CursorSlot },
  { id: 'scale', align: 'left', Component: ScaleSlot },
  { id: 'zoom', align: 'left', Component: ZoomSlot },
  { id: 'snap', align: 'left', Component: SnapSlot },
  { id: 'warnings', align: 'right', Component: WarningCountSlot },
];
