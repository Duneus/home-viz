import type { RenderContext } from '../../plan2d/types';
import type { Tool, ToolOverlayOf } from './types';

/** WP-10c, transferred to WP-40 in Phase 5: basic measure, then snapped measure (R-52). */
export const measureTool: Tool = {
  id: 'measure',
  cursor: () => 'crosshair',
  hint: () => '',
};

/** Draws `overlay.kind === 'measure'` (called by layers/overlays.ts). */
export function drawMeasureOverlay(_rc: RenderContext, _overlay: ToolOverlayOf<'measure'>): void {
  // WP-10c: scaffold, draws nothing yet
}
