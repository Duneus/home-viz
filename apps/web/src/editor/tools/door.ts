import type { RenderContext } from '../../plan2d/types';
import type { Tool, ToolOverlayOf } from './types';

/** WP-20: places a door on a wall (R-23). */
export const doorTool: Tool = {
  id: 'door',
  cursor: () => 'crosshair',
  hint: () => '',
};

/** Draws `overlay.kind === 'opening-preview'` for both the door and the window tool (called by layers/overlays.ts). */
export function drawOpeningPreviewOverlay(_rc: RenderContext, _overlay: ToolOverlayOf<'opening-preview'>): void {
  // WP-20: scaffold, draws nothing yet
}
