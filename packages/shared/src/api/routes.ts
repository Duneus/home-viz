import type { Id } from '@hvm/domain';

export type FileBucket = 'plans' | 'models' | 'thumbs';

const projects = '/api/projects';
const library = '/api/library';
const models = '/api/models';

/** Client-side URLs (A§8.7). */
export const routes = {
  health: '/api/health',
  projects,
  project: (id: Id) => `${projects}/${id}`,
  projectDoc: (id: Id) => `${projects}/${id}/doc`,
  projectViewState: (id: Id) => `${projects}/${id}/view-state`,
  projectPlan: (id: Id) => `${projects}/${id}/plan`,
  projectDetectionRuns: (id: Id) => `${projects}/${id}/detection-runs`,
  library,
  libraryQuery: (q: { q?: string; kind?: string }) => {
    const parts: string[] = [];
    if (q.q) parts.push(`q=${encodeURIComponent(q.q)}`);
    if (q.kind) parts.push(`kind=${encodeURIComponent(q.kind)}`);
    return parts.length > 0 ? `${library}?${parts.join('&')}` : library;
  },
  libraryItem: (id: Id) => `${library}/${id}`,
  libraryItemUsage: (id: Id) => `${library}/${id}/usage`,
  models,
  model: (id: Id) => `${models}/${id}`,
  modelsByIds: (ids: readonly Id[]) => `${models}?ids=${ids.join(',')}`,
  settings: '/api/settings',
  file: (bucket: FileBucket, file: string) => `/api/files/${bucket}/${file}`,
} as const;

/** Route patterns for Fastify registration (`:id` params), kept next to `routes` so they cannot drift. */
export const routePatterns = {
  health: '/api/health',
  projects,
  project: `${projects}/:id`,
  projectDoc: `${projects}/:id/doc`,
  projectViewState: `${projects}/:id/view-state`,
  projectPlan: `${projects}/:id/plan`,
  projectDetectionRuns: `${projects}/:id/detection-runs`,
  library,
  libraryItem: `${library}/:id`,
  libraryItemUsage: `${library}/:id/usage`,
  models,
  model: `${models}/:id`,
  settings: '/api/settings',
  file: '/api/files/:bucket/:file',
} as const;
