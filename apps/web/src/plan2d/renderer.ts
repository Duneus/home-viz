import { LAYERS } from './layers';
import type { Ctx2D, Layer, PlanRenderInput } from './types';
import type { Viewport } from './viewport';

export interface Surfaces {
  raster: Ctx2D;
  scene: Ctx2D;
}

/**
 * One per view instance (main view, compare A, compare B, export). Owns a Viewport and paints a PlanRenderInput
 * through the ordered layer list (A§7.6). The raster surface is repainted only when the camera, opacity or raster
 * change; the scene surface on any relevant store change. Export passes the same context for both surfaces.
 * A layer that throws is reported once and skipped, so one broken layer cannot blank the plan.
 */
export class PlanRenderer {
  readonly layers: readonly Layer[] = LAYERS;
  private reported = new Set<string>();

  constructor(public viewport: Viewport) {}

  setViewport(viewport: Viewport): void {
    this.viewport = viewport;
  }

  paint(input: PlanRenderInput, target: 'raster' | 'scene' | 'all', surfaces: Surfaces, pxPerCssPx = 1): void {
    const targets: ('raster' | 'scene')[] = target === 'all' ? ['raster', 'scene'] : [target];
    const cleared = new Set<Ctx2D>();
    for (const t of targets) {
      const ctx = surfaces[t];
      if (!cleared.has(ctx)) {
        cleared.add(ctx);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      }
      for (const layer of this.layers) {
        if (layer.target === t) this.drawLayer(layer, ctx, input, pxPerCssPx);
      }
    }
  }

  private drawLayer(layer: Layer, ctx: Ctx2D, input: PlanRenderInput, pxPerCssPx: number): void {
    ctx.save();
    ctx.setTransform(pxPerCssPx, 0, 0, pxPerCssPx, 0, 0);
    try {
      layer.draw({ ctx, vp: this.viewport, input, pxPerCssPx });
    } catch (e) {
      const key = `${layer.id}:${e instanceof Error ? e.message : String(e)}`;
      if (!this.reported.has(key)) {
        this.reported.add(key);
        console.error(`plan layer "${layer.id}" failed`, e);
      }
    } finally {
      ctx.restore();
    }
  }
}
