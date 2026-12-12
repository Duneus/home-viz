import { Vector3 } from 'three';
import type { Ray3 } from './interaction/types';
import type { SceneHandle } from './sceneHandle';

/** The pick ray (metres, Y up) through a client-space point of the 3D canvas. */
export function rayFromClient(handle: SceneHandle, clientX: number, clientY: number): Ray3 {
  const rect = handle.gl.domElement.getBoundingClientRect();
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
  handle.camera.updateMatrixWorld();
  const origin = handle.camera.getWorldPosition(new Vector3());
  const dir = new Vector3(ndcX, ndcY, 0.5).unproject(handle.camera).sub(origin).normalize();
  return { origin: [origin.x, origin.y, origin.z], dir: [dir.x, dir.y, dir.z] };
}
