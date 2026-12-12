import { registerTestHook } from './hooks';

/**
 * `resetFrameStats()` starts recording the time between animation frames (requestAnimationFrame), `frameStats()`
 * returns what was recorded since (N-01: p95 frame time while dragging or orbiting). The recording loop runs only
 * between the first reset and the unregistration, so a page nobody measures pays nothing. Called by View3D.
 * Returns the function that unregisters the hooks.
 */
export function registerPerfHooks(): () => void {
  let deltasMs: number[] = [];
  let last: number | null = null;
  let handle: number | null = null;

  const tick = (now: number): void => {
    if (last !== null) deltasMs.push(now - last);
    last = now;
    handle = requestAnimationFrame(tick);
  };

  const offs = [
    registerTestHook('resetFrameStats', () => {
      deltasMs = [];
      last = null;
      if (handle === null) handle = requestAnimationFrame(tick);
    }),
    registerTestHook('frameStats', () => ({ deltasMs: [...deltasMs] })),
  ];
  return () => {
    if (handle !== null) cancelAnimationFrame(handle);
    handle = null;
    for (const off of offs) off();
  };
}
