import type { ProjectSummary } from '@hvm/shared';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, describeError, isServerUnreachable } from '../api/client';
import { createProject, deleteProject, listProjects, renameProject } from '../api/endpoints';
import { navigate } from '../router';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/Dialog';
import { CircleAlert, House, Plus, RefreshCw } from '../ui/icons';
import { PageMessage } from '../ui/PageMessage';
import { ServerUnreachable } from '../ui/ServerUnreachable';
import { showToast } from '../ui/toastStore';
import { DropZone } from './DropZone';
import styles from './HomeScreen.module.css';
import { NewProjectCard } from './NewProjectCard';
import { ProjectCard } from './ProjectCard';
import { ProjectNameDialog } from './ProjectNameDialog';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; projects: ProjectSummary[] }
  | { status: 'unreachable' }
  | { status: 'error'; message: string };

type Dialogs = { kind: 'none' } | { kind: 'create' } | { kind: 'rename'; project: ProjectSummary };

/** Most recently modified first (R-01). The server already sorts; this keeps local edits in order too. */
export function sortProjects(projects: readonly ProjectSummary[]): ProjectSummary[] {
  return [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function HomeScreen() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [dialog, setDialog] = useState<Dialogs>({ kind: 'none' });
  const [toDelete, setToDelete] = useState<ProjectSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const projects = await listProjects(signal);
      setLoad({ status: 'ready', projects: sortProjects(projects) });
    } catch (e) {
      if (e instanceof ApiError && e.kind === 'aborted') return;
      setLoad(isServerUnreachable(e) ? { status: 'unreachable' } : { status: 'error', message: describeError(e) });
    }
  }, []);

  useEffect(() => {
    document.title = 'Projects - Home Viz Maker';
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  // A plan dropped outside the drop zone must not make the browser navigate to the file.
  useEffect(() => {
    const swallowFileDrag = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', swallowFileDrag);
    window.addEventListener('drop', swallowFileDrag);
    return () => {
      window.removeEventListener('dragover', swallowFileDrag);
      window.removeEventListener('drop', swallowFileDrag);
    };
  }, []);

  const retry = async () => {
    setLoad({ status: 'loading' });
    await refresh();
  };

  if (load.status === 'unreachable') return <ServerUnreachable onRetry={retry} />;
  if (load.status === 'error') {
    return (
      <PageMessage
        icon={<CircleAlert size={32} aria-hidden="true" />}
        title="Couldn't load your projects"
        tone="danger"
        alert
        testId="load-error"
        actions={
          <Button variant="primary" icon={<RefreshCw size={16} aria-hidden="true" />} onClick={() => void retry()}>
            Retry
          </Button>
        }
      >
        {load.message}
      </PageMessage>
    );
  }

  const projects = load.status === 'ready' ? load.projects : null;

  const create = async (name: string) => {
    const bundle = await createProject(name);
    setDialog({ kind: 'none' });
    await navigate(`/p/${bundle.project.id}`);
  };

  const rename = async (project: ProjectSummary, name: string) => {
    if (name !== project.name) {
      const updated = await renameProject(project.id, name);
      setLoad((l) =>
        l.status === 'ready'
          ? { status: 'ready', projects: sortProjects(l.projects.map((p) => (p.id === project.id ? updated : p))) }
          : l,
      );
    }
    setDialog({ kind: 'none' });
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteProject(toDelete.id);
    } catch (e) {
      // Already gone (another tab) counts as deleted.
      if (!(e instanceof ApiError && e.isNotFound)) {
        setDeleteError(describeError(e));
        setDeleteBusy(false);
        return;
      }
    }
    const { id, name } = toDelete;
    setLoad((l) => (l.status === 'ready' ? { status: 'ready', projects: l.projects.filter((p) => p.id !== id) } : l));
    setToDelete(null);
    setDeleteBusy(false);
    showToast({ kind: 'success', message: `Deleted "${name}".` });
  };

  const closeDelete = () => {
    setToDelete(null);
    setDeleteError(null);
  };

  return (
    <div className={styles.screen}>
      <header className={styles.topbar}>
        <span className={styles.brand}>
          <House size={22} aria-hidden="true" />
          Home Viz Maker
        </span>
        {projects && projects.length > 0 && (
          <Button
            variant="primary"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => setDialog({ kind: 'create' })}
          >
            New project
          </Button>
        )}
      </header>

      <main className={styles.main} aria-busy={projects === null}>
        {projects === null && <LoadingGrid />}

        {projects !== null && projects.length === 0 && (
          <div className={styles.empty} data-testid="empty-state">
            <h1 className={styles.heading}>Create your first project</h1>
            <p className={styles.lead}>
              Trace your apartment from a floor plan, then try furniture layouts in 2D and 3D. Everything stays on this
              computer.
            </p>
            <DropZone onStartEmpty={() => setDialog({ kind: 'create' })} />
          </div>
        )}

        {projects !== null && projects.length > 0 && (
          <>
            <div className={styles.titleRow}>
              <h1 className={styles.heading}>Projects</h1>
              <span className={styles.count}>
                {projects.length === 1 ? '1 project' : `${projects.length} projects`}
              </span>
            </div>
            <ul className={styles.grid} data-testid="project-grid">
              <li>
                <NewProjectCard onClick={() => setDialog({ kind: 'create' })} />
              </li>
              {projects.map((p) => (
                <li key={p.id}>
                  <ProjectCard
                    project={p}
                    onRename={(project) => setDialog({ kind: 'rename', project })}
                    onDelete={setToDelete}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>

      <ProjectNameDialog
        open={dialog.kind !== 'none'}
        mode={dialog.kind === 'rename' ? 'rename' : 'create'}
        initialName={dialog.kind === 'rename' ? dialog.project.name : ''}
        onSubmit={(name) => (dialog.kind === 'rename' ? rename(dialog.project, name) : create(name))}
        onClose={() => setDialog({ kind: 'none' })}
      />

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete this project?"
        message={
          <>
            <strong>{toDelete?.name}</strong> will be permanently deleted, including its floor plan and every layout in
            it. Your item library is not affected.
          </>
        }
        confirmLabel="Delete project"
        danger
        busy={deleteBusy}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onClose={closeDelete}
        testId="delete-dialog"
      />
    </div>
  );
}

function LoadingGrid() {
  return (
    <div className={styles.grid} role="status" aria-label="Loading projects">
      {[0, 1, 2].map((i) => (
        <div key={i} className={styles.skeleton} />
      ))}
    </div>
  );
}
