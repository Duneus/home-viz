import type { AppSettings, Id, ViewState } from '@hvm/domain';
import {
  type ApiErrorBody,
  type ProjectBundle,
  routes,
  type SaveDocRequest,
  type SaveDocResponse,
  type SaveViewStateRequest,
} from '@hvm/shared';

/** A non-2xx response. `status` is what the autosave error taxonomy keys on (A§7.4). */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(status: number, code: string | null, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/** The calls the store core makes. A local adapter: the shell's `api/` client (WP-03) can implement the same shape. */
export interface ProjectApi {
  getProject(id: Id): Promise<ProjectBundle>;
  putDoc(id: Id, req: SaveDocRequest, signal: AbortSignal): Promise<SaveDocResponse>;
  putViewState(id: Id, viewState: ViewState): Promise<void>;
  getSettings(): Promise<AppSettings>;
  putSettings(settings: AppSettings): Promise<void>;
}

async function errorOf(res: Response): Promise<HttpError> {
  let body: Partial<ApiErrorBody> | null = null;
  try {
    body = (await res.json()) as Partial<ApiErrorBody>;
  } catch {
    // not JSON (a proxy error page)
  }
  const code = body?.error?.code ?? null;
  const details = body?.error?.details === undefined ? '' : ` ${JSON.stringify(body.error.details)}`;
  const message = body?.error?.message ?? res.statusText;
  return new HttpError(res.status, code, `${res.status} ${code ?? ''} ${message}${details}`.replace(/ {2,}/g, ' '));
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw await errorOf(res);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const json = (method: 'PUT', body: unknown, extra: RequestInit = {}): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  ...extra,
});

export const httpProjectApi: ProjectApi = {
  getProject: (id) => request<ProjectBundle>(routes.project(id)),
  putDoc: (id, req, signal) => request<SaveDocResponse>(routes.projectDoc(id), json('PUT', req, { signal })),
  putViewState: (id, viewState) => {
    const body: SaveViewStateRequest = { viewState };
    return request<void>(routes.projectViewState(id), json('PUT', body, { keepalive: true }));
  },
  getSettings: () => request<AppSettings>(routes.settings),
  putSettings: (settings) => request<void>(routes.settings, json('PUT', settings, { keepalive: true })),
};
