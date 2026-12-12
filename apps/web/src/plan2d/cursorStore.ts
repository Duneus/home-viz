import type { Vec2 } from '@hvm/domain';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/**
 * The pointer position over the plan, in world cm (raster px before calibration). Kept outside the app store so a
 * pointer move re-renders only the status bar slot; the plan view writes it at most once per animation frame.
 */
export const cursorStore = createStore<{ world: Vec2 | null }>()(() => ({ world: null }));

export const setCursorWorld = (world: Vec2 | null): void => cursorStore.setState({ world });

export function useCursorWorld(): Vec2 | null {
  return useStore(cursorStore, (s) => s.world);
}
