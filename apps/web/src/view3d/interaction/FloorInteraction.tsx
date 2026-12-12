import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { type Mesh, type PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { walkStore } from '../../editor/actions/walk';
import { rayFromClient } from '../sceneRay';
import { useSceneStore } from '../sceneStore';
import { createFloorDrag, type FloorDragHost } from './floorDrag';
import type { Ray3 } from './types';

/** `controls` is the drei OrbitControls (`makeDefault`); only its `enabled` flag is used here. */
interface Toggleable {
  enabled: boolean;
}

/**
 * Mounts the 3D item interaction (R-56): listens to the canvas with `createFloorDrag`. The press listener runs in
 * the capture phase on the document, ahead of the orbit controls, and switches them off when the press lands on an
 * item, so a drag on an item never also orbits the camera.
 */
export function FloorInteraction() {
  const store = useSceneStore();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as Toggleable | null;

  useEffect(() => {
    const canvas = gl.domElement;
    const handle = { gl, scene, camera: camera as PerspectiveCamera, invalidate };
    const raycaster = new Raycaster();
    const host: FloorDragHost = {
      rayAt: (x, y) => rayFromClient(handle, x, y),
      viewportHeightPx: () => canvas.getBoundingClientRect().height,
      fovDeg: () => handle.camera.fov,
      setOrbitEnabled: (enabled) => {
        if (controls) controls.enabled = enabled;
      },
      occluded: (ray: Ray3, distanceM: number) => {
        const walls = scene.getObjectByName('walls') as Mesh | undefined;
        if (!walls) return false;
        raycaster.set(new Vector3(...ray.origin), new Vector3(...ray.dir));
        raycaster.far = distanceM;
        return raycaster.intersectObject(walls, false).length > 0;
      },
    };
    const floorDrag = createFloorDrag(store, host);
    const walking = () => walkStore.getState().active;
    const onCanvas = (e: Event) => e.target === canvas;

    let hoverId: string | null = null;
    const setHover = (id: string | null, locked: boolean) => {
      canvas.style.cursor = id === null ? '' : locked ? 'not-allowed' : 'move';
      if (id === hoverId) return;
      hoverId = id;
      store.getState().setHover(id === null ? null : { kind: 'item', placementId: id });
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !onCanvas(e) || walking()) return;
      if (!floorDrag.pointerDown(e)) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // no such pointer (a synthetic event): the window listeners still follow the drag
      }
    };
    const onMove = (e: PointerEvent) => {
      if (walking()) return;
      if (e.buttons === 0) {
        if (onCanvas(e)) {
          const over = floorDrag.hover(e);
          setHover(over?.id ?? null, over?.locked ?? false);
        }
        return;
      }
      floorDrag.pointerMove(e);
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      floorDrag.pointerUp(e);
      if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    const onLeave = () => setHover(null, false);
    const onCancel = () => floorDrag.cancel();

    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('pointerleave', onLeave);
    const stopWatching = store.subscribe(
      (s) => s.gesture,
      (g) => {
        if (!g) floorDrag.gestureEnded();
      },
    );
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      stopWatching();
      floorDrag.cancel();
      setHover(null, false);
    };
  }, [store, gl, scene, camera, invalidate, controls]);

  return null;
}
