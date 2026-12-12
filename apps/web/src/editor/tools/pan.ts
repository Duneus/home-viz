import type { Vec2 } from '@hvm/domain';
import type { Tool } from './types';

let drag: { last: Vec2 } | null = null;

/**
 * Drag panning (H tool). The plan view also drives this tool for the temporary pans (Space held, middle button), so
 * both behave the same. The camera is `view.camera2D`; while it is null (a fit is pending) there is nothing to pan.
 */
export const panTool: Tool = {
  id: 'pan',
  cursor: () => (drag ? 'grabbing' : 'grab'),
  hint: () => 'Drag to pan. Scroll or pinch to zoom, F to fit the view.',
  onPointerDown(i) {
    drag = { last: i.screen };
  },
  onPointerMove(i, { store }) {
    if (!drag) return;
    const cam = store.getState().view.camera2D;
    const dx = i.screen.x - drag.last.x;
    const dy = i.screen.y - drag.last.y;
    drag.last = i.screen;
    if (cam) store.getState().setCamera2D({ cx: cam.cx - dx / cam.zoom, cy: cam.cy - dy / cam.zoom, zoom: cam.zoom });
  },
  onPointerUp() {
    drag = null;
  },
  cancel() {
    const had = drag !== null;
    drag = null;
    return had;
  },
  deactivate() {
    drag = null;
  },
};
