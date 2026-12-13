import { lazy, Suspense, useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { deleteLibraryItem, libraryItemUsage, patchLibraryItem } from '../../api/endpoints';
import { glbImportStore } from '../../import/glb/openGlbImport';
import { ConfirmDialog, Dialog } from '../../ui/Dialog';
import { showToast } from '../../ui/Toast';
import { LibraryEditForm } from './LibraryEditForm';
import { libraryStore, refreshLibrary, useLibrary } from './libraryStore';

// Loaded on first use: three's loaders and the preview canvas are not needed until someone imports a model.
const GlbImportHost = lazy(() =>
  import('../../import/glb/GlbImportDialog').then((m) => ({ default: m.GlbImportHost })),
);

const errorText = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong.');

/**
 * Mounted once by the workspace: it loads the library when a project opens and hosts the library's dialogs (edit and
 * delete, R-34) and the GLB import dialog (R-35). The list itself is the "Library" tab of the Items drawer (`LibraryTab`).
 */
export function LibraryPanel() {
  useEffect(() => {
    void refreshLibrary();
  }, []);
  return (
    <>
      <EditDialog />
      <DeleteDialog />
      <GlbImport />
    </>
  );
}

/** Mounts the import dialog on first open and keeps it mounted, so closing it plays its exit like any dialog. */
function GlbImport() {
  const open = useStore(glbImportStore, (s) => s.open);
  const [everOpened, setEverOpened] = useState(open);
  useEffect(() => {
    if (open) setEverOpened(true);
  }, [open]);
  if (!everOpened) return null;
  return (
    <Suspense fallback={null}>
      <GlbImportHost />
    </Suspense>
  );
}

function EditDialog() {
  const item = useLibrary((s) => s.editing);
  const close = () => libraryStore.setState({ editing: null });
  return (
    <Dialog open={item !== null} onClose={close} title="Edit library item" testId="library-edit-dialog">
      {item && (
        <LibraryEditForm
          item={item}
          onCancel={close}
          onSave={async (patch) => {
            try {
              const saved = await patchLibraryItem(item.id, patch);
              libraryStore.setState((s) => ({ items: s.items.map((i) => (i.id === saved.id ? saved : i)) }));
              showToast({
                message: 'Library item updated. Items already on a plan keep their own copy.',
                kind: 'success',
              });
              close();
            } catch (e) {
              showToast({ message: `Could not update the library item. ${errorText(e)}`, kind: 'error' });
            }
          }}
        />
      )}
    </Dialog>
  );
}

function DeleteDialog() {
  const item = useLibrary((s) => s.deleting);
  const [usage, setUsage] = useState<{ placements: number; projects: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUsage(null);
    setError(null);
    if (!item) return;
    let current = true;
    libraryItemUsage(item.id)
      .then((u) => current && setUsage(u))
      .catch(() => current && setUsage(null));
    return () => {
      current = false;
    };
  }, [item]);

  const close = () => libraryStore.setState({ deleting: null });
  const used = usage && usage.placements > 0;
  const message = item ? (
    <>
      <p>
        Delete <strong>{item.name}</strong> from the library?
      </p>
      {used && (
        <p>
          It is used by {usage.placements} item{usage.placements === 1 ? '' : 's'} in {usage.projects} project
          {usage.projects === 1 ? '' : 's'}. They keep their own copy.
        </p>
      )}
    </>
  ) : null;

  return (
    <ConfirmDialog
      open={item !== null}
      title="Delete library item"
      message={message}
      confirmLabel="Delete"
      danger
      busy={busy}
      error={error}
      testId="library-delete-dialog"
      onClose={close}
      onConfirm={async () => {
        if (!item) return;
        setBusy(true);
        setError(null);
        try {
          await deleteLibraryItem(item.id);
          libraryStore.setState((s) => ({ items: s.items.filter((i) => i.id !== item.id), deleting: null }));
        } catch (e) {
          setError(`Could not delete it. ${errorText(e)}`);
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
