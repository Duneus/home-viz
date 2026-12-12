import type { Camera2D, Vec2 } from '@hvm/domain';

/** R-28: zoom range 5 %-2000 %; zoom 1 (= 100 %) is one working-raster px per CSS px. */
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 20;

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export interface WorldBounds {
  min: Vec2;
  max: Vec2;
}

/**
 * Pure camera maths (A§7.6). `Camera2D` is in working-raster px (centre) and CSS px per raster px (zoom); the world
 * is in cm, `cmPerPx` apart (1 before calibration, so world = raster px). The camera therefore survives a
 * recalibration unchanged. Methods return new cameras; nothing is mutated.
 */
export class Viewport {
  constructor(
    readonly cam: Camera2D,
    readonly widthCss: number,
    readonly heightCss: number,
    /** 1 before calibration. */
    readonly cmPerPx: number,
  ) {}

  /** CSS px per world cm. */
  get pxPerCm(): number {
    return this.cam.zoom / this.cmPerPx;
  }

  worldToScreen(p: Vec2): Vec2 {
    const k = this.pxPerCm;
    return {
      x: (p.x - this.cam.cx * this.cmPerPx) * k + this.widthCss / 2,
      y: (p.y - this.cam.cy * this.cmPerPx) * k + this.heightCss / 2,
    };
  }

  screenToWorld(p: Vec2): Vec2 {
    const k = this.pxPerCm;
    return {
      x: (p.x - this.widthCss / 2) / k + this.cam.cx * this.cmPerPx,
      y: (p.y - this.heightCss / 2) / k + this.cam.cy * this.cmPerPx,
    };
  }

  cmPerScreenPx(): number {
    return this.cmPerPx / this.cam.zoom;
  }

  /** The world rectangle currently on screen. */
  visibleWorld(): WorldBounds {
    return {
      min: this.screenToWorld({ x: 0, y: 0 }),
      max: this.screenToWorld({ x: this.widthCss, y: this.heightCss }),
    };
  }

  /** Sets the canvas transform so that drawing in world cm lands on screen (`pxPerCssPx` = device pixel ratio). */
  applyWorldTransform(ctx: Transformable, pxPerCssPx = 1): void {
    const k = this.pxPerCm * pxPerCssPx;
    const origin = this.worldToScreen({ x: 0, y: 0 });
    ctx.setTransform(k, 0, 0, k, origin.x * pxPerCssPx, origin.y * pxPerCssPx);
  }

  /** Zooms by `factor` keeping the world point under `screen` fixed. Clamped to [MIN_ZOOM, MAX_ZOOM] (R-28). */
  zoomAt(screen: Vec2, factor: number): Camera2D {
    const zoom = clampZoom(this.cam.zoom * factor);
    // The raster point under the cursor must stay put: cx' = cx + (sx - w/2) * (1/zoom - 1/zoom').
    const shift = 1 / this.cam.zoom - 1 / zoom;
    return {
      cx: this.cam.cx + (screen.x - this.widthCss / 2) * shift,
      cy: this.cam.cy + (screen.y - this.heightCss / 2) * shift,
      zoom,
    };
  }

  /** Moves the content by (dx, dy) CSS px on screen. */
  panBy(dxCss: number, dyCss: number): Camera2D {
    return { cx: this.cam.cx - dxCss / this.cam.zoom, cy: this.cam.cy - dyCss / this.cam.zoom, zoom: this.cam.zoom };
  }

  /** The camera that shows `boundsWorld` (cm) completely with `marginCss` of air; zoom is clamped. */
  fit(boundsWorld: WorldBounds, marginCss: number): Camera2D {
    const wCm = Math.max(boundsWorld.max.x - boundsWorld.min.x, 1e-6);
    const hCm = Math.max(boundsWorld.max.y - boundsWorld.min.y, 1e-6);
    const availW = Math.max(this.widthCss - 2 * marginCss, 1);
    const availH = Math.max(this.heightCss - 2 * marginCss, 1);
    const zoom = clampZoom(Math.min(availW / wCm, availH / hCm) * this.cmPerPx);
    return {
      cx: (boundsWorld.min.x + boundsWorld.max.x) / 2 / this.cmPerPx,
      cy: (boundsWorld.min.y + boundsWorld.max.y) / 2 / this.cmPerPx,
      zoom,
    };
  }
}

interface Transformable {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

/** A wheel event of a mouse: roughly one notch is 100 px (Chrome) or 3 lines (Firefox). */
const MOUSE_WHEEL_MIN_DELTA = 40;

/**
 * ctrlKey (pinch) -> zoom; deltaMode != 0 or (deltaX = 0 and integer |deltaY| >= 40) -> mouse wheel -> zoom;
 * else pan (two-finger scroll).
 */
export function classifyWheel(e: {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}): 'zoom' | 'pan' {
  if (e.ctrlKey) return 'zoom';
  if (e.deltaMode !== 0) return 'zoom';
  if (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= MOUSE_WHEEL_MIN_DELTA) return 'zoom';
  return 'pan';
}

/** Zoom factor of one wheel event: pinch gestures report small deltas, mouse wheels large ones. */
export function wheelZoomFactor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
  const delta = Math.max(-300, Math.min(300, e.deltaY * lines));
  return Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
}
