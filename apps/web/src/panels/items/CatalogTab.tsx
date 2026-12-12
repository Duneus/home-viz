import { CATALOG } from '@hvm/domain';
import { specFromCatalog } from '../../editor/actions/itemSpecs';
import { placeSpec } from '../../editor/actions/placeItem';
import { useAppStoreApi } from '../../store/store';
import { Box } from '../../ui/icons';
import { GlyphThumb } from './GlyphThumb';
import styles from './ItemsPanel.module.css';
import { ItemTile, sizeText } from './ItemTile';
import { itemsPanelStore, useItemsPanel } from './itemsPanelStore';

/** The 19 built-in types (R-30) plus the entry to the custom box (R-31), filtered by the search text. */
export function CatalogTab() {
  const store = useAppStoreApi();
  const query = useItemsPanel((s) => s.query)
    .trim()
    .toLowerCase();
  const entries = CATALOG.filter((e) => e.label.toLowerCase().includes(query));
  const showBox = 'custom box'.includes(query) || 'box'.includes(query);

  return (
    <ul className={styles.grid} aria-label="Catalog">
      {showBox && (
        <li className={styles.tile}>
          <button
            type="button"
            className={`${styles.tileMain} ${styles.boxTile}`}
            onClick={() => itemsPanelStore.setState({ boxDialogOpen: true })}
            data-testid="catalog-custom-box"
            title="Add a box of any size and colour"
          >
            <span className={styles.thumb}>
              <Box size={26} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <span className={styles.tileName}>Custom box…</span>
            <span className={styles.tileSize}>Set your own size</span>
          </button>
        </li>
      )}
      {entries.map((entry) => {
        const spec = specFromCatalog(entry);
        return (
          <ItemTile
            key={entry.type}
            payload={{ spec, libraryItemId: null }}
            thumb={<GlyphThumb item={spec} />}
            subtitle={sizeText(spec)}
            onAdd={() => placeSpec(store, spec)}
            testId={`catalog-${entry.type}`}
          />
        );
      })}
      {entries.length === 0 && !showBox && <li className={styles.empty}>No catalog item matches "{query}".</li>}
    </ul>
  );
}
