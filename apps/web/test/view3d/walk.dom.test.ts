// @vitest-environment jsdom
import { closestPointOnSegment, walkBlockingSegments, wallGeometryCached } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWalkActive, walkActions, walkStore } from '../../src/editor/actions/walk';
import { runCaptures } from '../../src/editor/keyboard/capture';
import { createAppStore } from '../../src/store/store';
import { registerPerfHooks } from '../../src/testing/perfHooks';
import { type OrbitLike, startWalkSession, WALK_SPEED_CM_S } from '../../src/view3d/controls/walkSession';
import { EYE_HEIGHT_M, WALK_RADIUS_CM } from '../../src/view3d/controls/walkStart';

function setup() {
  const doc = fixtureDoc.apartment();
  doc.calibration = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 };
  const store = createAppStore({
    projectId: 'p',
    doc,
    view: {
      step: 'furnish',
      viewMode: 'split',
      activeLayoutId: Object.keys(doc.layouts)[0] ?? null,
      camera2D: null,
      camera3D: null,
      planHidden: false,
    },
    plan: null,
    modelAssets: [],
  });
  const camera = new PerspectiveCamera(50, 1.6, 0.05, 500);
  camera.position.set(8, 7, 9);
  const controls: OrbitLike = { enabled: true, target: new Vector3(1.5, 0, 1.5), update: vi.fn() };
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const onExit = vi.fn();
  const invalidate = vi.fn();
  const session = startWalkSession({ store, camera, canvas, controls, invalidate, onExit });
  const segs = walkBlockingSegments(wallGeometryCached(doc.walls, doc.openings));
  return { store, camera, controls, canvas, onExit, invalidate, session, segs };
}

const key = (code: string, o: { key?: string; shiftKey?: boolean } = {}) =>
  ({
    code,
    key: o.key ?? code,
    shiftKey: o.shiftKey ?? false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
  }) as KeyboardEvent;
const down = (code: string, o?: { key?: string; shiftKey?: boolean }) => runCaptures(key(code, o));
const up = (code: string) => window.dispatchEvent(new KeyboardEvent('keyup', { code }));

const planPos = (c: PerspectiveCamera) => ({ x: c.position.x * 100, y: c.position.z * 100 });
const clearance = (segs: ReturnType<typeof walkBlockingSegments>, p: { x: number; y: number }) =>
  Math.min(
    ...segs.map((s) => {
      const c = closestPointOnSegment(s, p);
      return Math.hypot(p.x - c.x, p.y - c.y);
    }),
  );
const runFrames = (s: { frame(d: number): void }, n: number, dt = 1 / 60) => {
  for (let i = 0; i < n; i++) s.frame(dt);
};

afterEach(() => {
  setWalkActive(false);
  document.body.innerHTML = '';
});

describe('walk session', () => {
  it('starts at eye height inside the apartment (on the spot the orbit camera looked at), orbit off, fov wider', () => {
    const w = setup();
    expect(w.camera.position.y).toBeCloseTo(EYE_HEIGHT_M, 9);
    expect(planPos(w.camera)).toEqual({ x: 150, y: 150 });
    expect(clearance(w.segs, planPos(w.camera))).toBeGreaterThan(WALK_RADIUS_CM);
    expect(w.controls.enabled).toBe(false);
    expect(w.camera.fov).toBeGreaterThan(50);
    expect(w.store.getState().toasts.some((t) => /Walk mode/.test(t.text))).toBe(true);
    w.session.stop();
  });

  it('W walks forward at 1.4 m/s, Shift runs at twice that, S walks back', () => {
    const w = setup();
    const start = planPos(w.camera);
    const forward = new Vector3();
    w.camera.getWorldDirection(forward);
    down('KeyW');
    runFrames(w.session, 60); // one second
    up('KeyW');
    const moved = planPos(w.camera);
    expect(Math.hypot(moved.x - start.x, moved.y - start.y)).toBeCloseTo(WALK_SPEED_CM_S, 0);
    expect(Math.sign(moved.x - start.x)).toBe(Math.sign(forward.x));
    expect(Math.sign(moved.y - start.y)).toBe(Math.sign(forward.z));

    const before = planPos(w.camera);
    down('KeyS', { shiftKey: true });
    runFrames(w.session, 30);
    up('KeyS');
    const back = planPos(w.camera);
    expect(Math.hypot(back.x - before.x, back.y - before.y)).toBeCloseTo(WALK_SPEED_CM_S, 0); // 0.5 s at 2.8 m/s
    expect(w.camera.position.y).toBeCloseTo(EYE_HEIGHT_M, 9);
    w.session.stop();
  });

  it('A and D strafe, the left and right arrows turn', () => {
    const w = setup();
    const yaw0 = w.camera.rotation.y;
    down('ArrowLeft');
    runFrames(w.session, 30);
    up('ArrowLeft');
    expect(w.camera.rotation.y).toBeGreaterThan(yaw0 + 0.5);
    const p0 = planPos(w.camera);
    down('KeyD');
    runFrames(w.session, 30);
    up('KeyD');
    const p1 = planPos(w.camera);
    const right = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), w.camera.rotation.y);
    expect((p1.x - p0.x) * right.x + (p1.y - p0.y) * right.z).toBeGreaterThan(50);
    w.session.stop();
  });

  it('never gets closer than the radius to a wall: it slides along it instead', () => {
    const w = setup();
    down('KeyW');
    runFrames(w.session, 600, 1 / 30); // ten seconds in one direction, through whatever is in the way
    up('KeyW');
    expect(clearance(w.segs, planPos(w.camera))).toBeGreaterThanOrEqual(WALK_RADIUS_CM - 0.01);
    down('KeyA');
    down('KeyW');
    runFrames(w.session, 600, 1 / 30);
    expect(clearance(w.segs, planPos(w.camera))).toBeGreaterThanOrEqual(WALK_RADIUS_CM - 0.01);
    w.session.stop();
  });

  it('captures every key but Esc; Esc asks to leave', () => {
    const w = setup();
    expect(down('KeyZ', { key: 'z' })).toBe(true);
    expect(down('Digit2', { key: '2' })).toBe(true);
    expect(w.onExit).not.toHaveBeenCalled();
    expect(down('Escape', { key: 'Escape' })).toBe(true);
    expect(w.onExit).toHaveBeenCalledTimes(1);
    w.session.stop();
    expect(runCaptures(key('KeyZ', { key: 'z' }))).toBe(false); // the capture is gone
  });

  it('stop gives the orbit camera back: position, target, fov, controls on', () => {
    const w = setup();
    down('KeyW');
    runFrames(w.session, 30);
    up('KeyW');
    w.session.stop();
    expect(w.camera.position.toArray()).toEqual([8, 7, 9]);
    expect(w.controls.target.toArray()).toEqual([1.5, 0, 1.5]);
    expect(w.camera.fov).toBe(50);
    expect(w.controls.enabled).toBe(true);
    expect(w.controls.update).toHaveBeenCalled();
  });

  it('dragging looks around where the pointer lock is refused; pitch is limited', () => {
    const w = setup();
    const yaw0 = w.camera.rotation.y;
    w.canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    const move = new MouseEvent('mousemove', { bubbles: true });
    Object.defineProperty(move, 'movementX', { value: 100 });
    Object.defineProperty(move, 'movementY', { value: -100000 });
    document.dispatchEvent(move);
    expect(w.camera.rotation.y).toBeLessThan(yaw0);
    expect(w.camera.rotation.x).toBeLessThanOrEqual(1.45);
    expect(w.camera.rotation.x).toBeGreaterThan(1.4);
    window.dispatchEvent(new MouseEvent('pointerup'));
    w.session.stop();
  });
});

describe('toggleWalk', () => {
  it('toggles the walk state and opens the 3D view from 2D', () => {
    const { store } = setup();
    store.getState().setViewMode('2d');
    walkActions.toggleWalk({ store });
    expect(walkStore.getState().active).toBe(true);
    expect(store.getState().view.viewMode).toBe('3d');
    walkActions.toggleWalk({ store });
    expect(walkStore.getState().active).toBe(false);
  });

  it('keeps the split view when it is already showing 3D', () => {
    const { store } = setup();
    walkActions.toggleWalk({ store });
    expect(store.getState().view.viewMode).toBe('split');
  });
});

describe('perf hooks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { __hvm?: unknown }).__hvm;
  });

  it('records the time between animation frames after a reset', () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => callbacks.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const off = registerPerfHooks();
    const hooks = (
      globalThis as unknown as { __hvm: { frameStats(): { deltasMs: number[] }; resetFrameStats(): void } }
    ).__hvm;
    expect(callbacks).toHaveLength(0); // nothing runs until a measurement starts
    hooks.resetFrameStats();
    for (const t of [100, 116, 133, 166]) callbacks.shift()?.(t);
    expect(hooks.frameStats().deltasMs.map((d) => Math.round(d))).toEqual([16, 17, 33]);
    hooks.resetFrameStats();
    expect(hooks.frameStats().deltasMs).toEqual([]);
    off();
    expect((globalThis as { __hvm?: object }).__hvm).toEqual({});
    vi.unstubAllGlobals();
  });
});
