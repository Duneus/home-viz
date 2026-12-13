import type { AppStoreApi } from '../store/store';
import { CAMERA_FOV_DEG, DEFAULT_ASPECT, directionOf, type PresetKind, presetCamera } from './cameraPresets';
import { getSceneHandle } from './sceneHandle';
import { selectFramingBounds } from './sceneSelectors';

/** Frames the plan with a camera preset (R-55): writes `view.camera3D`, which the CameraRig then applies. */
export function applyCameraPreset(store: AppStoreApi, kind: PresetKind): void {
  const s = store.getState();
  const handle = getSceneHandle();
  const current = s.view.camera3D;
  const camera = presetCamera(kind, selectFramingBounds(s), {
    fovDeg: handle?.camera.fov ?? CAMERA_FOV_DEG,
    aspect: handle?.camera.aspect || DEFAULT_ASPECT,
    ...(current ? { currentDirection: directionOf(current) ?? undefined } : {}),
  });
  s.setCamera3D(camera);
}
