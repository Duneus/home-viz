import { specOf } from '../../editor/actions/itemSpecs';
import { placeSpec } from '../../editor/actions/placeItem';
import { openGlbImport } from '../../import/glb/openGlbImport';
import { useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { Pencil, Trash2, Upload } from '../../ui/icons';
import { GlyphThumb } from '../items/GlyphThumb';
import styles from '../items/ItemsPanel.module.css';
import { ItemTile, sizeText } from '../items/ItemTile';
import { useItemsPanel } from '../items/itemsPanelStore';
import { libraryStore, refreshLibrary, sortedLibrary, useLibrary } from './libraryStore';

/** The Library tab (R-34): search, thumbnails, add (click or drag), edit, delete, and "Upload GLB". */
export function LibraryTab() {
  const store = useAppStoreApi();
  const items = useLibrary((s) => s.items);
  const status = useLibrary((s) => s.status);
  const query = useItemsPanel((s) => s.query)
    .trim()
    .toLowerCase();

  const shown = sortedLibrary(items).filter((i) => i.name.toLowerCase().includes(query));

  return (
    <>
      <div className={styles.libraryTools}>
        <Button
          size="sm"
          icon={<Upload size={14} aria-hidden="true" />}
          onClick={openGlbImport}
          data-testid="upload-glb"
        >
          Upload GLB
        </Button>
      </div>
      {status === 'error' && (
        <p className={styles.empty} role="alert">
          The library could not be loaded.{' '}
          <button type="button" className={styles.linkButton} onClick={() => void refreshLibrary()}>
            Try again
          </button>
        </p>
      )}
      {status !== 'error' && items.length === 0 && (
        <p className={styles.empty} data-testid="library-empty">
          {status === 'loading' || status === 'idle'
            ? 'Loading the library…'
            : 'Items you save from a layout appear here.'}
        </p>
      )}
      <ul className={styles.grid} aria-label="Library">
        {shown.map((item) => {
          const spec = specOf(item);
          return (
            <ItemTile
              key={item.id}
              payload={{ spec, libraryItemId: item.id }}
              thumb={
                item.thumbnailUrl ? (
                  <img src={item.thumbnailUrl} alt="" width={56} height={56} className={styles.thumbImage} />
                ) : (
                  <GlyphThumb item={item} />
                )
              }
              subtitle={sizeText(item)}
              onAdd={() => placeSpec(store, spec, { libraryItemId: item.id })}
              testId={`library-item-${item.id}`}
              actions={
                <>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`Edit ${item.name}`}
                    title="Edit"
                    onClick={() => libraryStore.setState({ editing: item })}
                    data-testid={`library-edit-${item.id}`}
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`Delete ${item.name}`}
                    title="Delete"
                    onClick={() => libraryStore.setState({ deleting: item })}
                    data-testid={`library-delete-${item.id}`}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </>
              }
            />
          );
        })}
      </ul>
      {items.length > 0 && shown.length === 0 && <p className={styles.empty}>No library item matches "{query}".</p>}
    </>
  );
}
