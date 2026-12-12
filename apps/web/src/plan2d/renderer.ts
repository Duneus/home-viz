import { notImplemented } from '@hvm/domain';
import { LAYERS } from './layers';
import type { Layer, PlanRenderInput } from './types';
import type { Viewport } from './viewport';

/**
 * One per view instance (main view, compare A, compare B, export). Owns a Viewport and paints a PlanRenderInput
 * through the ordered layer list (A§7.6). WP-10b defines the constructor and paint API; the shape below is a
 * starting point.
 */
export class PlanRenderer {
  readonly layers: readonly Layer[] = LAYERS;

  constructor(_viewport: Viewport) {
    notImplemented('PlanRenderer', 'WP-10b');
  }
  paint(_input: PlanRenderInput, _target: 'raster' | 'scene' | 'all'): void {
    notImplemented('PlanRenderer.paint', 'WP-10b');
  }
}
