import type { Id, Vec2 } from '@hvm/domain';

/**
 * Gesture controllers are view-agnostic (A§7.3): they take world-cm points, a tolerance in cm and modifiers. The
 * 2D tools and the 3D floor-drag handler both feed them, so a drag started in 3D shows distance labels in 2D.
 */
export interface GesturePointer {
  world: Vec2;
  toleranceCm: number;
  alt: boolean;
  shift: boolean;
  sourceView: '2d' | '3d';
}

export interface GestureController {
  /** Feed the next pointer position; updates the gesture preview. */
  move(p: GesturePointer): void;
  /** Commit the latest valid preview as ONE history step. */
  commit(): void;
  /** Esc: discard, no history step. */
  cancel(): void;
}

export type SubjectIds = readonly Id[];
