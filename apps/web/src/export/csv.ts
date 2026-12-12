import { exportFileName, itemsCsv } from '@hvm/domain';
import { selectActivePlacements, selectWarnings } from '../store/selectors';
import { showToast } from '../ui/toastStore';
import { downloadBlob } from './download';
import type { ExportContext } from './exportItems';

/**
 * R-65: the items of the current layout as CSV (UTF-8 with BOM from the domain, RFC 4180), with the warnings of each
 * item and the model asset names, downloaded as `<project>-<layout>-items-YYYYMMDD.csv` (R-66).
 */
export async function exportItemsCsv(ctx: ExportContext): Promise<void> {
  const state = ctx.store.getState();
  const layoutId = state.view.activeLayoutId;
  const layout = layoutId ? state.doc.layouts[layoutId] : undefined;
  const placements = selectActivePlacements(state);
  if (!layout || placements.length === 0) {
    showToast({ message: 'Nothing to export: this layout has no items yet.', kind: 'info' });
    return;
  }
  const assetNames = new Map(Object.values(state.modelAssets).map((a) => [a.id, a.originalName] as const));
  const csv = itemsCsv({ layoutName: layout.name, placements, warnings: selectWarnings(state), assetNames });
  downloadBlob(
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    exportFileName(ctx.projectName, layout.name, 'items', new Date()),
  );
  showToast({
    message: `Item list saved: ${placements.length} item${placements.length === 1 ? '' : 's'}.`,
    kind: 'success',
  });
}
