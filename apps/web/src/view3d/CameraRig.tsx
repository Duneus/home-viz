import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { type ComponentRef, useEffect, useRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { boundsRadius, CAMERA_FOV_DEG, MAX_POLAR_ANGLE, MIN_ORBIT_DISTANCE_M, presetCamera } from './cameraPresets';
import { WalkRig } from './controls/WalkRig';
import { selectSceneBounds } from './sceneSelectors';
import { useSceneStore } from './sceneStore';

type Controls = ComponentRef<typeof OrbitControls>;

const SAME_EPS_M = 1e-4;

/** Orbit camera (R-55) with the persisted `view.camera3D` as its source of truth, plus the walk rig mount (WP-50). */
export function CameraRig() {
  const store = useSceneStore();
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const invalidate = useThree((s) => s.invalidate);
  const controls = useRef<Controls>(null);

  // Store -> camera: first open (null = isometric preset), presets, and a recalibration/undo that rescales the view.
  useEffect(() => {
    const apply = () => {
      const orbit = controls.current;
      if (!orbit) return;
      const s = store.getState();
      const wanted =
        s.view.camera3D ??
        presetCamera('iso', selectSceneBounds(s), { fovDeg: CAMERA_FOV_DEG, aspect: camera.aspect || 1 });
      const [px, py, pz] = wanted.position;
      const [tx, ty, tz] = wanted.target;
      const moved =
        Math.abs(camera.position.x - px) > SAME_EPS_M ||
        Math.abs(camera.position.y - py) > SAME_EPS_M ||
        Math.abs(camera.position.z - pz) > SAME_EPS_M ||
        Math.abs(orbit.target.x - tx) > SAME_EPS_M ||
        Math.abs(orbit.target.y - ty) > SAME_EPS_M ||
        Math.abs(orbit.target.z - tz) > SAME_EPS_M;
      if (!moved) return;
      camera.position.set(px, py, pz);
      orbit.target.set(tx, ty, tz);
      orbit.update();
      camera.far = Math.max(500, boundsRadius(selectSceneBounds(s)) * 8);
      camera.updateProjectionMatrix();
      invalidate();
    };
    apply();
    return store.subscribe((s) => s.view.camera3D, apply);
  }, [store, camera, invalidate]);

  // Camera -> store: when the user lets go of the mouse (persisted by the session's debounced pusher).
  const onEnd = () => {
    const orbit = controls.current;
    if (!orbit) return;
    const p = camera.position;
    const t = orbit.target;
    store.getState().setCamera3D({ position: [p.x, p.y, p.z], target: [t.x, t.y, t.z] });
  };

  return (
    <>
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping={false}
        zoomToCursor
        minDistance={MIN_ORBIT_DISTANCE_M}
        maxDistance={400}
        maxPolarAngle={MAX_POLAR_ANGLE}
        onEnd={onEnd}
      />
      <WalkRig />
    </>
  );
}
