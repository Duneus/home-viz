import type { AppSettings, Id, ViewState } from '@hvm/domain';
import type { ProjectBundle, SaveDocRequest, SaveDocResponse } from '@hvm/shared';
import { getProject, getSettings, saveDoc, saveSettings, saveViewState } from '../api/endpoints';

/**
 * The calls the store core makes. The one HTTP client is `api/client.ts` (typed per route in `api/endpoints.ts`);
 * this is only the seam tests replace. Failures are the client's `ApiError`: a numeric `status` for HTTP errors (the
 * autosave taxonomy of A§7.4 keys on it), none for an unreachable server. `putDoc` honours the caller's `signal`
 * (autosave's own 4 s timeout).
 */
export interface ProjectApi {
  getProject(id: Id): Promise<ProjectBundle>;
  putDoc(id: Id, req: SaveDocRequest, signal: AbortSignal): Promise<SaveDocResponse>;
  putViewState(id: Id, viewState: ViewState): Promise<void>;
  getSettings(): Promise<AppSettings>;
  putSettings(settings: AppSettings): Promise<void>;
}

export const httpProjectApi: ProjectApi = {
  getProject: (id) => getProject(id),
  putDoc: (id, req, signal) => saveDoc(id, req.baseRev, req.doc, signal),
  putViewState: (id, viewState) => saveViewState(id, viewState),
  getSettings: () => getSettings(),
  putSettings: async (settings) => {
    await saveSettings(settings);
  },
};
