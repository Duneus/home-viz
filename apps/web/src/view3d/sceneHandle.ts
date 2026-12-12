import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';

/**
 * The live 3D scene as seen from outside the canvas: PNG export, the camera-preset actions, the test hooks and the
 * drop handler all need the renderer, the camera and the canvas element. `View3D` registers it while mounted.
 */
export interface SceneHandle {
  gl: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** Ask for one more frame (`frameloop="demand"`). */
  invalidate(): void;
}

let current: SceneHandle | null = null;

export function registerSceneHandle(handle: SceneHandle): () => void {
  current = handle;
  return () => {
    if (current === handle) current = null;
  };
}

export function getSceneHandle(): SceneHandle | null {
  return current;
}

/** Camera layer of everything that must not appear in an export: selection outlines and gizmos. */
export const UI_LAYER = 1;

/* ---- Observable scene facts, mirrored as `data-*` attributes on the view container (E2E asserts on them) ---- */

let statsElement: HTMLElement | null = null;
const published = new Map<string, string>();

/** The element that mirrors the published stats; pass null on unmount. */
export function setStatsElement(el: HTMLElement | null): void {
  statsElement = el;
  if (!el) return;
  for (const [key, value] of published) el.setAttribute(`data-${key}`, value);
}

/** Records a scene fact under `data-<key>` (kebab-case). Cheap enough to call on every rebuild. */
export function publishStat(key: string, value: string | number | boolean): void {
  const text = String(value);
  published.set(key, text);
  statsElement?.setAttribute(`data-${key}`, text);
}
