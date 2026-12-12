import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { useStore } from 'zustand';
import { setWalkActive, walkStore } from '../../editor/actions/walk';
import { FloorInteraction } from '../interaction/FloorInteraction';
import { useSceneStore } from '../sceneStore';
import { type OrbitLike, startWalkSession, type WalkSession } from './walkSession';

/** Runs a walk session while `walkStore.active` (R-57): see `startWalkSession`. */
function WalkController() {
  const store = useSceneStore();
  const active = useStore(walkStore, (s) => s.active);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as OrbitLike | null;
  const session = useRef<WalkSession | null>(null);

  useEffect(() => {
    // The orbit controls register themselves a render after mounting; entering walk mode from the 2D view waits for them.
    if (!active || !controls) return;
    const running = startWalkSession({
      store,
      camera,
      canvas: gl.domElement,
      controls,
      invalidate,
      onExit: () => setWalkActive(false),
    });
    session.current = running;
    return () => {
      running.stop();
      session.current = null;
    };
  }, [active, controls, store, camera, gl, invalidate]);

  // Leaving the 3D view while walking (view mode 2D) ends the walk.
  useEffect(() => () => setWalkActive(false), []);

  useFrame((_, delta) => session.current?.frame(delta));
  return null;
}

/**
 * The 3D editing hosts that live next to the orbit controls (`CameraRig` mounts this): picking and dragging items on
 * the floor (R-56) and first-person walking (R-57).
 */
export function WalkRig() {
  return (
    <>
      <FloorInteraction />
      <WalkController />
    </>
  );
}
