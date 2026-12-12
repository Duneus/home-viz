import { createStore } from 'zustand/vanilla';
import type { ActionRun } from './types';

/**
 * Walk mode is a state of the 3D view, not of the project: it is never saved and never undoable (R-57). `WalkRig`
 * (view3d/controls) starts and stops the first-person camera when `active` changes, and sets it back to false when
 * the 3D view goes away or the walker leaves with Esc.
 */
export const walkStore = createStore<{ active: boolean }>(() => ({ active: false }));

export const setWalkActive = (active: boolean): void => {
  if (walkStore.getState().active !== active) walkStore.setState({ active });
};

/** P: enter/leave walk mode (R-57). From the 2D-only view it opens the 3D view first. */
export const walkActions = {
  toggleWalk: ({ store }) => {
    if (walkStore.getState().active) {
      setWalkActive(false);
      return;
    }
    const s = store.getState();
    if (s.view.viewMode === '2d') s.setViewMode('3d');
    setWalkActive(true);
  },
} as const satisfies Record<string, ActionRun>;
