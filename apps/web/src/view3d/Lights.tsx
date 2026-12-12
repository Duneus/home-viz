import { useThree } from '@react-three/fiber';
import { useLayoutEffect, useRef } from 'react';
import type { DirectionalLight } from 'three';
import { useStore } from 'zustand';
import { selectRenderDoc } from '../store/selectors';
import { boundsRadius } from './cameraPresets';
import { selectSceneBounds } from './sceneSelectors';
import { useSceneStore } from './sceneStore';

/** Direction toward the sun: from the left and front of the default isometric camera, so shadows read clearly. */
const SUN_DIRECTION: readonly [number, number, number] = [-0.5, 1, 0.62];
const MIN_RADIUS_M = 3;
const SHADOW_MAP_SIZE = 2048;

/** Hemisphere light plus one shadow-casting directional light whose frustum is fitted to the plan (A§7.8). */
export function Lights() {
  const store = useSceneStore();
  const bounds = useStore(store, selectSceneBounds);
  const shadows = useStore(store, (s) => selectRenderDoc(s).settings.shadows);
  const invalidate = useThree((s) => s.invalidate);
  const sun = useRef<DirectionalLight>(null);

  useLayoutEffect(() => {
    const light = sun.current;
    if (!light) return;
    const r = Math.max(boundsRadius(bounds), MIN_RADIUS_M);
    const cx = (bounds.min[0] + bounds.max[0]) / 2;
    const cy = (bounds.min[1] + bounds.max[1]) / 2;
    const cz = (bounds.min[2] + bounds.max[2]) / 2;
    const len = Math.hypot(...SUN_DIRECTION);
    light.position.set(
      cx + (SUN_DIRECTION[0] / len) * r * 2,
      cy + (SUN_DIRECTION[1] / len) * r * 2,
      cz + (SUN_DIRECTION[2] / len) * r * 2,
    );
    light.target.position.set(cx, cy, cz);
    light.target.updateMatrixWorld();
    const cam = light.shadow.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = r * 0.2;
    cam.far = r * 4;
    cam.updateProjectionMatrix();
    invalidate();
  }, [bounds, invalidate]);

  return (
    <>
      <hemisphereLight args={['#ffffff', '#e2dacd', 1.9]} />
      <directionalLight
        ref={sun}
        intensity={1.8}
        color="#fff6ea"
        castShadow={shadows}
        shadow-mapSize={[SHADOW_MAP_SIZE, SHADOW_MAP_SIZE]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />
    </>
  );
}
