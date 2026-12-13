import type { AppState, AppStoreApi } from '../store/store';
import { export3dPng } from '../view3d/export3d';
import { exportItemsCsv } from './csv';
import { exportObj } from './obj/exportObj';
import { export2dPng } from './png2d';

export interface ExportContext {
  store: AppStoreApi;
  projectName: string;
}

export interface ExportItem {
  id: 'png3d' | 'png2d' | 'csv' | 'obj';
  label: string;
  /** Disabled entries show `reason` as a tooltip. */
  available(s: AppState): { enabled: boolean; reason: string | null };
  run(ctx: ExportContext): Promise<void>;
}

/** Export menu entries (R-63..R-66). Created complete by WP-00; owners fill the files imported above. */
export const EXPORT_ITEMS: readonly ExportItem[] = [
  { id: 'png3d', label: '3D view as PNG', available: () => ({ enabled: true, reason: null }), run: export3dPng },
  { id: 'png2d', label: '2D plan as PNG', available: () => ({ enabled: true, reason: null }), run: export2dPng },
  { id: 'obj', label: '3D model (.obj)', available: () => ({ enabled: true, reason: null }), run: exportObj },
  { id: 'csv', label: 'Item list as CSV', available: () => ({ enabled: true, reason: null }), run: exportItemsCsv },
];
