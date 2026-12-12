import type { Camera2D, ProjectDoc, Vec2 } from '@hvm/domain';
import type { AppStore } from '../store/store';

export interface ClientPoint {
  x: number;
  y: number;
}

/**
 * Typed test hooks (A§7.13). Playwright uses them to click exact plan coordinates instead of guessing pixels.
 * Each package registers its own from its own file (`registerTestHook`); E2E specs may only mutate through
 * `mutateDoc` (or `PUT /doc` seeding), never through UI owned by a later package.
 */
export interface HvmTestHooks {
  /** storeHooks.ts (WP-10a) */
  getState(): AppStore;
  getDoc(): ProjectDoc;
  /** `store.execute(label, recipe)`, post-op validated: the only mutating hook. */
  mutateDoc<R>(label: string, recipe: (d: ProjectDoc) => R): R;
  /** planHooks.ts (WP-10b) */
  worldToClient(view: 'plan' | 'compareA' | 'compareB', p: Vec2): ClientPoint | null;
  setCamera2D(cam: Camera2D): void;
  /** view3dHooks.ts (WP-11) */
  floorToClient(p: Vec2): ClientPoint | null;
  loseContext(): void;
  /** perfHooks.ts (WP-50): requestAnimationFrame deltas since the last reset (N-01). */
  frameStats(): { deltasMs: number[] };
  resetFrameStats(): void;
}

type HookHost = typeof globalThis & { __hvm?: Partial<HvmTestHooks> };

/** Installs `window.__hvm` (read-mostly; local-only app, harmless in every build) and sets one hook. */
export function registerTestHook<K extends keyof HvmTestHooks>(name: K, fn: HvmTestHooks[K]): () => void {
  const host = globalThis as HookHost;
  host.__hvm ??= {};
  const hooks = host.__hvm;
  hooks[name] = fn;
  return () => {
    if (hooks[name] === fn) delete hooks[name];
  };
}
