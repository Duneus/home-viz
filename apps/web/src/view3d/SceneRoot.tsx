import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { CameraRig } from './CameraRig';
import { Floor } from './Floor';
import { FloorInteraction } from './interaction/FloorInteraction';
import { Lights } from './Lights';
import { MissingModelBoxes } from './MissingModelBoxes';
import { ModelItems } from './ModelItems';
import { ProceduralItems } from './ProceduralItems';
import { Selection3D } from './Selection3D';
import { publishStat, registerSceneHandle, UI_LAYER } from './sceneHandle';
import { Walls } from './Walls';

/** Publishes the live renderer, scene and camera (export, presets, test hooks) and shows the UI layer on screen. */
function SceneBridge({ onContextLost }: { onContextLost: () => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    camera.layers.enable(UI_LAYER);
    return registerSceneHandle({ gl, scene, camera: camera as PerspectiveCamera, invalidate });
  }, [gl, scene, camera, invalidate]);

  // Counts rendered frames (`data-frames`): E2E waits for it to settle before taking a screenshot.
  const frames = useRef(0);
  useEffect(() => publishStat('ready', false), []);
  useFrame(() => {
    publishStat('frames', ++frames.current);
    // `data-ready`: the first frame has been drawn (the callback runs before the render, so wait for the next tick).
    if (frames.current === 1) requestAnimationFrame(() => publishStat('ready', true));
  });

  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (e: Event) => {
      e.preventDefault(); // lets the browser restore the context if it can; Retry remounts the canvas anyway
      onContextLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [gl, onContextLost]);

  return null;
}

/** The r3f scene graph of A§7.8 (children of `<Canvas>`). */
export function SceneRoot({ onContextLost }: { onContextLost: () => void }) {
  return (
    <>
      <color attach="background" args={['#e9e7e2']} />
      <SceneBridge onContextLost={onContextLost} />
      <Lights />
      <Floor />
      <Walls />
      <ProceduralItems />
      <ModelItems />
      <MissingModelBoxes />
      <Selection3D />
      <FloorInteraction />
      <CameraRig />
    </>
  );
}
