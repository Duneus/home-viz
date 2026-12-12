import type { StoreAccess } from './docSlice';
import type { RasterHandle, SessionActions } from './store';

export const DEFAULT_TOAST_TTL_MS = 6000; // plan §5.5

const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Release the decoded bitmaps of a raster that is no longer shown. */
export function releaseRaster(raster: RasterHandle | null): void {
  if (!raster) return;
  const bitmaps = [raster.overview.bitmap, raster.texture.bitmap];
  if (raster.full.kind === 'single') bitmaps.push(raster.full.bitmap);
  else for (const t of raster.full.tiles) bitmaps.push(t.bitmap);
  for (const b of bitmaps) b.close?.();
}

/**
 * Session state: never persisted, never in history. A toast with `ttlMs > 0` removes itself after that time;
 * `ttlMs: 0` stays until dismissed (the persistent "Changes can't be saved" toast).
 */
export function createSessionActions({ getState, setState }: StoreAccess): SessionActions {
  let toastSeq = 0;
  return {
    setTool(tool) {
      if (getState().tool === tool) return;
      setState({ tool, toolOverlay: null });
    },
    setSelection(selection) {
      setState({ selection });
    },
    setHover(hit) {
      if (sameJson(getState().hover, hit)) return;
      setState({ hover: hit });
    },
    setOverlay(toolOverlay) {
      setState({ toolOverlay });
    },
    setProposal(proposal) {
      setState({ proposal });
    },
    setDetectionUi(patch) {
      setState((s) => ({ detectionUi: { ...s.detectionUi, ...patch } }));
    },
    setModifiers(patch) {
      const cur = getState().modifiers;
      const next = { ...cur, ...patch };
      if (next.alt === cur.alt && next.shift === cur.shift && next.space === cur.space) return;
      setState({ modifiers: next });
    },
    pushToast(toast) {
      toastSeq += 1;
      const id = `toast-${toastSeq}`;
      const ttlMs = toast.ttlMs ?? DEFAULT_TOAST_TTL_MS;
      setState((s) => ({ toasts: [...s.toasts, { ...toast, id, ttlMs }] }));
      if (ttlMs > 0) setTimeout(() => getState().dismissToast(id), ttlMs);
      return id;
    },
    dismissToast(id) {
      if (!getState().toasts.some((t) => t.id === id)) return;
      setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },
    setPlan(plan) {
      setState({ plan });
    },
    setRaster(raster, rasterStatus) {
      const prev = getState().raster;
      if (prev && prev !== raster) releaseRaster(prev);
      setState({ raster, rasterStatus });
    },
    addModelAssets(assets) {
      if (assets.length === 0) return;
      setState((s) => ({ modelAssets: { ...s.modelAssets, ...Object.fromEntries(assets.map((a) => [a.id, a])) } }));
    },
    setSaveState(patch) {
      setState((s) => ({ save: { ...s.save, ...patch } }));
    },
  };
}
