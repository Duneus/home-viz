import type { Camera2D, Camera3D, ViewState } from '@hvm/domain';
import { availabilityInput, toolAvailability } from '../editor/availability';
import type { StoreAccess } from './docSlice';
import type { ViewActions } from './store';

const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * View state (A§7.4): persisted by the session (debounced PUT), never in history. Setters skip no-op updates so
 * subscribers on `view` do not fire.
 */
export function createViewActions({ getState, setState }: StoreAccess): ViewActions {
  const patchView = <K extends keyof ViewState>(key: K, value: ViewState[K]): boolean => {
    if (sameJson(getState().view[key], value)) return false;
    setState((s) => ({ view: { ...s.view, [key]: value } }));
    return true;
  };

  return {
    setStep(step) {
      if (!patchView('step', step)) return;
      // Switching step clears the selection (R-27) and drops a tool the new step does not offer.
      const s = getState();
      const keepTool = toolAvailability(availabilityInput(s), s.tool).enabled;
      setState({ selection: { kind: 'none' }, toolOverlay: null, ...(keepTool ? {} : { tool: 'select' as const }) });
    },
    setViewMode(mode) {
      patchView('viewMode', mode);
    },
    setActiveLayout(layoutId) {
      if (!patchView('activeLayoutId', layoutId)) return;
      if (getState().selection.kind === 'items') setState({ selection: { kind: 'none' } }); // placements are per layout
    },
    setCamera2D(camera: Camera2D | null) {
      patchView('camera2D', camera);
    },
    setCamera3D(camera: Camera3D | null) {
      patchView('camera3D', camera);
    },
    setPlanHidden(hidden) {
      patchView('planHidden', hidden);
    },
  };
}
