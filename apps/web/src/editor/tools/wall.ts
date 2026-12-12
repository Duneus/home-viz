import type { RenderContext } from '../../plan2d/types';
import type { Tool, ToolOverlayOf } from './types';

/** WP-20: wall chain drawing (R-22). */
export const wallTool: Tool = {
  id: 'wall',
  cursor: () => 'crosshair',
  hint: () => '',
};

/** Draws `overlay.kind === 'wall-chain'` (called by layers/overlays.ts). */
export function drawWallChainOverlay(_rc: RenderContext, _overlay: ToolOverlayOf<'wall-chain'>): void {
  // WP-20: scaffold, draws nothing yet
}
