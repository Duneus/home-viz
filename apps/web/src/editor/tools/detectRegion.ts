import type { RenderContext } from '../../plan2d/types';
import type { Tool, ToolOverlayOf } from './types';

/** WP-21: draws overlay.region for the detection dialog. */
export const detectRegionTool: Tool = {
  id: 'detect-region',
  cursor: () => 'crosshair',
  hint: () => '',
};

/** Draws `overlay.kind === 'region'` (called by layers/overlays.ts). */
export function drawRegionOverlay(_rc: RenderContext, _overlay: ToolOverlayOf<'region'>): void {
  // WP-21: scaffold, draws nothing yet
}
