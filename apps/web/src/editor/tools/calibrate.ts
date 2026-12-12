import type { RenderContext } from '../../plan2d/types';
import type { Tool, ToolOverlayOf } from './types';

/** WP-10c: two clicks, then the length prompt (R-11). */
export const calibrateTool: Tool = {
  id: 'calibrate',
  cursor: () => 'crosshair',
  hint: () => '',
};

/** Draws `overlay.kind === 'calibrate'` (called by layers/overlays.ts). */
export function drawCalibrateOverlay(_rc: RenderContext, _overlay: ToolOverlayOf<'calibrate'>): void {
  // WP-10c: scaffold, draws nothing yet
}
