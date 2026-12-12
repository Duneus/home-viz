import { Vector3 } from 'three';
import { getSceneHandle } from '../view3d/sceneHandle';
import { registerTestHook } from './hooks';

/**
 * `floorToClient(p)`: where the plan point p (cm, on the floor) appears on screen, or null when the 3D view is not
 * showing. `loseContext()`: simulates a WebGL context loss (E2E of the "3D view unavailable" overlay).
 * Called by View3D. Returns the function that unregisters the hooks.
 */
export function registerView3dHooks(): () => void {
  const offs = [
    registerTestHook('floorToClient', (p) => {
      const handle = getSceneHandle();
      if (!handle) return null;
      const rect = handle.gl.domElement.getBoundingClientRect();
      handle.camera.updateMatrixWorld();
      const ndc = new Vector3(p.x / 100, 0, p.y / 100).project(handle.camera);
      return { x: rect.left + ((ndc.x + 1) / 2) * rect.width, y: rect.top + ((1 - ndc.y) / 2) * rect.height };
    }),
    registerTestHook('loseContext', () => {
      getSceneHandle()?.gl.getContext().getExtension('WEBGL_lose_context')?.loseContext();
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
