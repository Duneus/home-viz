import type { Id, Placement, Warning } from '@hvm/domain';
import { selectActivePlacements, selectCmPerPx, selectWarnings } from '../../store/selectors';
import { type AppState, useAppStore, useAppStoreApi } from '../../store/store';
import { AlertTriangle, Lock } from '../../ui/icons';
import { GlyphThumb } from './GlyphThumb';
import styles from './ItemsPanel.module.css';
import { useItemsPanel } from './itemsPanelStore';

const NO_WARNINGS: ReadonlyMap<Id, Warning[]> = new Map();

/** Warnings of the active layout; a failing pass must not break the list. */
function warningsOf(s: AppState): ReadonlyMap<Id, Warning[]> {
  try {
    return selectWarnings(s);
  } catch {
    return NO_WARNINGS;
  }
}

/** R-41: the placements of the active layout with warning icons; a click selects the item and brings it into view. */
export function InLayoutTab() {
  const store = useAppStoreApi();
  const query = useItemsPanel((s) => s.query)
    .trim()
    .toLowerCase();
  const placements = useAppStore(selectActivePlacements);
  const warnings = useAppStore(warningsOf);
  const selected = useAppStore((s) => (s.selection.kind === 'items' ? s.selection.placementIds : []));
  const shown = placements.filter((p) => p.name.toLowerCase().includes(query));

  const select = (p: Placement, additive: boolean) => {
    const s = store.getState();
    const ids = additive && s.selection.kind === 'items' ? [...new Set([...s.selection.placementIds, p.id])] : [p.id];
    s.setSelection({ kind: 'items', placementIds: ids });
    // Pan, keeping the zoom, so the item is in the middle of the plan.
    const cmPerPx = selectCmPerPx(s) ?? 1;
    const cam = s.view.camera2D;
    if (cam) s.setCamera2D({ ...cam, cx: p.xCm / cmPerPx, cy: p.yCm / cmPerPx });
  };

  if (placements.length === 0) {
    return <p className={styles.empty}>Nothing in this layout yet. Add items from the catalog or the library.</p>;
  }
  return (
    <ul className={styles.list} aria-label="Items in this layout">
      {shown.map((p) => {
        const issues = warnings.get(p.id)?.length ?? 0;
        return (
          <li key={p.id}>
            <button
              type="button"
              className={`${styles.row} ${selected.includes(p.id) ? styles.rowSelected : ''}`}
              onClick={(e) => select(p, e.shiftKey)}
              data-testid={`layout-item-${p.id}`}
            >
              <GlyphThumb item={p} size={32} />
              <span className={styles.rowText}>
                <span className={styles.tileName}>{p.name}</span>
                <span className={styles.tileSize}>
                  {p.widthCm} × {p.depthCm} cm
                </span>
              </span>
              {p.locked && <Lock size={13} aria-label="Locked" className={styles.rowIcon} />}
              {issues > 0 && (
                <AlertTriangle
                  size={14}
                  aria-label={`${issues} warning${issues === 1 ? '' : 's'}`}
                  className={styles.rowWarning}
                />
              )}
            </button>
          </li>
        );
      })}
      {shown.length === 0 && <li className={styles.empty}>No item matches "{query}".</li>}
    </ul>
  );
}
