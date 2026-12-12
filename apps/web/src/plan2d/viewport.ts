import { type Camera2D, notImplemented, type Vec2 } from '@hvm/domain';

const WP = 'WP-10b';

/** Pure and unit-tested (A§7.6). */
export class Viewport {
  constructor(_cam: Camera2D, _widthCss: number, _heightCss: number, _cmPerPx: number /* 1 before calibration */) {
    notImplemented('Viewport', WP);
  }
  worldToScreen(_p: Vec2): Vec2 {
    return notImplemented('Viewport.worldToScreen', WP);
  }
  screenToWorld(_p: Vec2): Vec2 {
    return notImplemented('Viewport.screenToWorld', WP);
  }
  cmPerScreenPx(): number {
    return notImplemented('Viewport.cmPerScreenPx', WP);
  }
  /** Clamps zoom to [0.05, 20] (R-28). */
  zoomAt(_screen: Vec2, _factor: number): Camera2D {
    return notImplemented('Viewport.zoomAt', WP);
  }
  panBy(_dxCss: number, _dyCss: number): Camera2D {
    return notImplemented('Viewport.panBy', WP);
  }
  fit(_boundsWorld: { min: Vec2; max: Vec2 }, _marginCss: number): Camera2D {
    return notImplemented('Viewport.fit', WP);
  }
}

/**
 * ctrlKey (pinch) -> zoom; deltaMode != 0 or (deltaX = 0 and integer |deltaY| >= 40) -> mouse wheel -> zoom;
 * else pan.
 */
export const classifyWheel: (e: {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}) => 'zoom' | 'pan' = () => notImplemented('classifyWheel', WP);
