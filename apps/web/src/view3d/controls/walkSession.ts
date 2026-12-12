import { type BlockingSegment, type WallGeometry, walkBlockingSegments, walkStep } from '@hvm/domain';
import type { PerspectiveCamera, Vector3 } from 'three';
import { pushCapture } from '../../editor/keyboard/capture';
import { selectActivePlacements, selectGeometry } from '../../store/selectors';
import type { AppStoreApi } from '../../store/store';
import { CAMERA_FOV_DEG } from '../cameraPresets';
import { publishStat } from '../sceneHandle';
import { chooseWalkStart, EYE_HEIGHT_M, WALK_RADIUS_CM } from './walkStart';

/** R-57: 1.4 m/s, Shift doubles it. */
export const WALK_SPEED_CM_S = 140;
export const RUN_FACTOR = 2;
/** Arrow keys left and right turn the view at this rate (rad/s). */
const TURN_RATE = 1.6;
/** Mouse look, radians per pixel of pointer movement. */
const LOOK_SENSITIVITY = 0.0022;
const MAX_PITCH = 1.45;
/** A frame after a long idle must not teleport the walker. */
const MAX_FRAME_S = 0.1;
/** Walking indoors wants a wider view than the orbit camera. */
const WALK_FOV_DEG = 70;

/** The orbit controls (drei) as far as walking uses them. */
export interface OrbitLike {
  enabled: boolean;
  target: Vector3;
  update(): unknown;
}

export interface WalkDeps {
  store: AppStoreApi;
  camera: PerspectiveCamera;
  canvas: HTMLElement;
  controls: OrbitLike | null;
  invalidate(): void;
  /** Esc (or losing the pointer lock) was pressed: the owner turns walk mode off, which calls `stop`. */
  onExit(): void;
}

export interface WalkSession {
  /** One animation frame: moves the walker. */
  frame(deltaS: number): void;
  /** Gives the orbit camera back. */
  stop(): void;
}

const MOVE_KEYS: Readonly<Record<string, 'forward' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight'>> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowLeft: 'turnLeft',
  ArrowRight: 'turnRight',
};

const segmentsCache = new WeakMap<WallGeometry, BlockingSegment[]>();
const segmentsOf = (geo: WallGeometry): BlockingSegment[] => {
  let segs = segmentsCache.get(geo);
  if (!segs) {
    segs = walkBlockingSegments(geo);
    segmentsCache.set(geo, segs);
  }
  return segs;
};

/**
 * First-person walking (R-57): the camera stands 1.65 m above the floor, WASD or the arrows move (Shift runs; the
 * left and right arrows turn), the mouse looks (pointer lock; where the browser refuses the lock, dragging looks),
 * `walkStep` keeps the walker 25 cm from walls and windows and lets doors and passages through. Every key except
 * Esc is captured while it runs. Starts at a free spot inside the apartment (`chooseWalkStart`); `stop` puts the
 * orbit camera back where it was.
 */
export function startWalkSession(deps: WalkDeps): WalkSession {
  const { store, camera, canvas, controls } = deps;
  const state = store.getState();
  const saved = {
    position: camera.position.clone(),
    target: controls?.target.clone() ?? null,
    fov: camera.fov,
  };

  const geo = selectGeometry(state);
  const placements = selectActivePlacements(state);
  const orbit = saved.target
    ? {
        position: [saved.position.x, saved.position.y, saved.position.z] as const,
        target: [saved.target.x, saved.target.y, saved.target.z] as const,
      }
    : null;
  const bounds = geo.bounds ?? itemBounds(placements);
  const start = chooseWalkStart(segmentsOf(geo), bounds, orbit);

  let x = start.x;
  let y = start.y;
  let yaw = start.yawRad;
  let pitch = 0;
  const keys = new Set<string>();
  let shift = false;
  let dragging = false;
  let wasLocked = false;
  let stopped = false;
  let wasMoving = false;

  if (controls) controls.enabled = false;
  camera.fov = WALK_FOV_DEG;
  camera.rotation.order = 'YXZ';
  camera.updateProjectionMatrix();

  const publish = (): void => {
    publishStat('walk-pos', `${x.toFixed(1)},${y.toFixed(1)},${((yaw * 180) / Math.PI).toFixed(1)}`);
  };
  const place = (): void => {
    camera.position.set(x / 100, EYE_HEIGHT_M, y / 100);
    camera.rotation.set(pitch, yaw, 0);
    publish();
    deps.invalidate();
  };
  place();
  publishStat('walk', 'on');

  const look = (dx: number, dy: number): void => {
    yaw -= dx * LOOK_SENSITIVITY;
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch - dy * LOOK_SENSITIVITY));
    place();
  };

  const releaseKeys = pushCapture((e) => {
    if (e.key === 'Escape') {
      deps.onExit();
      return true;
    }
    shift = e.shiftKey;
    const move = MOVE_KEYS[e.code];
    if (move) keys.add(move);
    deps.invalidate();
    return true; // walking owns the keyboard
  });
  const onKeyUp = (e: KeyboardEvent): void => {
    shift = e.shiftKey;
    const move = MOVE_KEYS[e.code];
    if (move) keys.delete(move);
  };
  const onBlur = (): void => keys.clear();
  const onMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement === canvas || dragging) look(e.movementX, e.movementY);
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (e.target !== canvas || e.button !== 0) return;
    dragging = true;
    if (document.pointerLockElement !== canvas) capturePointer(canvas, e.pointerId);
    void requestLock();
  };
  const onPointerUp = (): void => {
    dragging = false;
  };
  const onLockChange = (): void => {
    if (document.pointerLockElement === canvas) wasLocked = true;
    else if (wasLocked && !stopped) deps.onExit(); // the browser took the lock back (Esc): leave walk mode
  };

  async function requestLock(): Promise<void> {
    if (document.pointerLockElement === canvas) return;
    try {
      await (canvas.requestPointerLock() as Promise<void> | undefined);
    } catch {
      // refused (no user gesture, denied): dragging looks instead
    }
  }

  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', onLockChange);
  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp);
  void requestLock();
  store.getState().pushToast({
    kind: 'info',
    text: 'Walk mode: W A S D or the arrows to move, mouse to look (drag if the pointer is not captured), Shift to run, Esc to leave.',
    ttlMs: 7000,
  });

  return {
    frame(deltaS) {
      if (stopped) return;
      // The first frame after a pause has an arbitrary delta (the loop only runs on demand): count it as one 60 Hz frame.
      const dt = wasMoving ? Math.min(deltaS, MAX_FRAME_S) : 1 / 60;
      const forward = (keys.has('forward') ? 1 : 0) - (keys.has('back') ? 1 : 0);
      const strafe = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      const turn = (keys.has('turnLeft') ? 1 : 0) - (keys.has('turnRight') ? 1 : 0);
      wasMoving = forward !== 0 || strafe !== 0 || turn !== 0;
      if (!wasMoving) return;
      yaw += turn * TURN_RATE * dt;
      if (forward || strafe) {
        const norm = Math.hypot(forward, strafe);
        const step = (WALK_SPEED_CM_S * (shift ? RUN_FACTOR : 1) * dt) / norm;
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        // three.js looks along -z at yaw 0 and plan y is z: forward = (-sin, -cos), right = (cos, -sin)
        const moved = walkStep(
          { x, y },
          { x: (-sin * forward + cos * strafe) * step, y: (-cos * forward - sin * strafe) * step },
          WALK_RADIUS_CM,
          segmentsOf(selectGeometry(store.getState())),
        );
        x = moved.x;
        y = moved.y;
      }
      place(); // asks for the next frame, so the walk goes on while a key is held
    },

    stop() {
      if (stopped) return;
      stopped = true;
      releaseKeys();
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      camera.fov = saved.fov || CAMERA_FOV_DEG;
      camera.rotation.order = 'XYZ';
      camera.updateProjectionMatrix();
      // The orbit camera comes back as it was; a preset chosen meanwhile (view.camera3D) wins.
      const wanted = store.getState().view.camera3D;
      camera.position.set(...(wanted?.position ?? [saved.position.x, saved.position.y, saved.position.z]));
      if (controls) {
        if (wanted) controls.target.set(...wanted.target);
        else if (saved.target) controls.target.copy(saved.target);
        controls.enabled = true;
        controls.update();
      }
      publishStat('walk', 'off');
      deps.invalidate();
    },
  };
}

/** Keeps pointer events on the canvas while the button is down (a synthetic or stale pointer id is refused: ignore). */
function capturePointer(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // no such pointer: the drag still works while the pointer stays over the canvas
  }
}

function itemBounds(placements: readonly { xCm: number; yCm: number }[]) {
  if (placements.length === 0) return null;
  const xs = placements.map((p) => p.xCm);
  const ys = placements.map((p) => p.yCm);
  return {
    min: { x: Math.min(...xs), y: Math.min(...ys) },
    max: { x: Math.max(...xs), y: Math.max(...ys) },
  };
}
