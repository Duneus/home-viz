import type { Id } from '@hvm/domain';
import { useCallback, useEffect, useState } from 'react';
import { closeProject, loadProject } from '../store/loadProject';
import { httpProjectApi, type ProjectApi } from '../store/projectApi';
import type { AppStoreApi } from '../store/store';

export type ProjectLoad =
  | { status: 'loading' }
  | { status: 'ready'; store: AppStoreApi; name: string }
  | { status: 'not-found' }
  | { status: 'unreachable' }
  | { status: 'error'; message: string };

const statusOf = (e: unknown): number | null => {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
};

/** Classifies a failed load: 404 = no such project, no HTTP status at all = the server did not answer. */
export function classifyLoadError(e: unknown): Exclude<ProjectLoad, { status: 'loading' | 'ready' }> {
  const status = statusOf(e);
  if (status === 404) return { status: 'not-found' };
  if (status === null) return { status: 'unreachable' };
  return { status: 'error', message: e instanceof Error ? e.message : 'The project could not be loaded.' };
}

/**
 * Opens the project in the store core while the workspace is mounted: `loadProject` on mount, `closeProject` on
 * unmount or when the id changes. A load that finishes after the workspace has gone is closed again (React
 * StrictMode mounts twice). Also returns the project's name (the store only holds the document) and `retry`.
 */
export function useProject(projectId: Id, api: ProjectApi = httpProjectApi): ProjectLoad & { retry(): void } {
  const [load, setLoad] = useState<ProjectLoad>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the load on Retry
  useEffect(() => {
    let cancelled = false;
    let opened: AppStoreApi | null = null;
    setLoad({ status: 'loading' });
    let name = '';
    const namedApi: ProjectApi = {
      ...api,
      getProject: async (id) => {
        const bundle = await api.getProject(id);
        name = bundle.project.name;
        return bundle;
      },
    };
    loadProject(projectId, { api: namedApi }).then(
      (store) => {
        if (cancelled) return closeProject(store);
        opened = store;
        setLoad({ status: 'ready', store, name });
      },
      (e) => {
        if (!cancelled) setLoad(classifyLoadError(e));
      },
    );
    return () => {
      cancelled = true;
      if (opened) closeProject(opened);
    };
  }, [projectId, api, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...load, retry };
}
