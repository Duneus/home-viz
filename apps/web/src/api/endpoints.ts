import type { AppSettings, Id, ProjectDoc, ViewState } from '@hvm/domain';
import {
  type CreateDetectionRunResponse,
  type DetectionRunInput,
  type HealthResponse,
  type LibraryItemDto,
  type LibraryItemInput,
  type LibraryItemPatch,
  type LibraryListResponse,
  type LibraryUsageResponse,
  type ModelAssetDto,
  type ModelImportResponse,
  type ModelListResponse,
  type PlanFileDto,
  type ProjectBundle,
  type ProjectListResponse,
  type ProjectSummary,
  routes,
  type SaveDocRequest,
  type SaveDocResponse,
} from '@hvm/shared';
import { api, UPLOAD_TIMEOUT_MS } from './client';

/** Typed endpoint functions (A§8.7). One function per route; no caching (the server is local and fast). */

export const health = (signal?: AbortSignal) => api.get<HealthResponse>(routes.health, { signal });

/* ---- Projects ---- */
export async function listProjects(signal?: AbortSignal): Promise<ProjectSummary[]> {
  return (await api.get<ProjectListResponse>(routes.projects, { signal })).projects;
}
export const createProject = (name: string) => api.post<ProjectBundle>(routes.projects, { name });
export const getProject = (id: Id, signal?: AbortSignal) => api.get<ProjectBundle>(routes.project(id), { signal });
export const renameProject = (id: Id, name: string) => api.patch<ProjectSummary>(routes.project(id), { name });
export const deleteProject = (id: Id) => api.delete(routes.project(id));

export function saveDoc(id: Id, baseRev: number, doc: ProjectDoc, signal?: AbortSignal) {
  const body: SaveDocRequest = { baseRev, doc };
  return api.put<SaveDocResponse>(routes.projectDoc(id), body, { signal, timeoutMs: UPLOAD_TIMEOUT_MS });
}
export const saveViewState = (id: Id, viewState: ViewState) =>
  api.put<void>(routes.projectViewState(id), { viewState }, { keepalive: true });
export const createDetectionRun = (id: Id, run: DetectionRunInput) =>
  api.post<CreateDetectionRunResponse>(routes.projectDetectionRuns(id), run);

/** `form` carries `original`, `raster?`, `thumb` and `meta` (JSON `PlanUploadMeta`), A§8.7. */
export const uploadPlan = (id: Id, form: FormData, signal?: AbortSignal) =>
  api.post<PlanFileDto>(routes.projectPlan(id), form, { signal, timeoutMs: UPLOAD_TIMEOUT_MS });

/* ---- Library and models ---- */
export async function listLibrary(query: { q?: string; kind?: string } = {}, signal?: AbortSignal) {
  return (await api.get<LibraryListResponse>(routes.libraryQuery(query), { signal })).items;
}
export const createLibraryItem = (input: LibraryItemInput) => api.post<LibraryItemDto>(routes.library, input);
export const patchLibraryItem = (id: Id, patch: LibraryItemPatch) =>
  api.patch<LibraryItemDto>(routes.libraryItem(id), patch);
export const deleteLibraryItem = (id: Id) => api.delete(routes.libraryItem(id));
export const libraryItemUsage = (id: Id) => api.get<LibraryUsageResponse>(routes.libraryItemUsage(id));

/** `form` carries `file`, `thumb?` and `meta` (JSON `ModelImportMeta`). */
export const importModel = (form: FormData, signal?: AbortSignal) =>
  api.post<ModelImportResponse>(routes.models, form, { signal, timeoutMs: UPLOAD_TIMEOUT_MS });
export const getModel = (id: Id) => api.get<ModelAssetDto>(routes.model(id));
export async function getModels(ids: readonly Id[], signal?: AbortSignal): Promise<ModelAssetDto[]> {
  if (ids.length === 0) return [];
  return (await api.get<ModelListResponse>(routes.modelsByIds(ids), { signal })).assets;
}

/* ---- Settings ---- */
export const getSettings = () => api.get<AppSettings>(routes.settings);
export const saveSettings = (settings: AppSettings) =>
  api.put<AppSettings>(routes.settings, settings, { keepalive: true });
