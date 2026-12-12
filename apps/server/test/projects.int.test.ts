import { createDefaultDoc } from '@hvm/domain';
import type { ProjectBundle, ProjectSummary, SaveDocResponse } from '@hvm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProject,
  errorOf,
  placement,
  startServer,
  type TestServer,
  uuid,
  viewState,
  withPlacements,
} from './helpers';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.close());

const get = (url: string) => s.app.inject({ method: 'GET', url });
const send = (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  s.app.inject({ method, url, payload: payload as object | undefined });

describe('project CRUD', () => {
  it('creates a project with one default layout and returns the bundle', async () => {
    const res = await send('POST', '/api/projects', { name: '  My flat  ' });
    expect(res.statusCode).toBe(201);
    const bundle = res.json() as ProjectBundle;
    expect(bundle.project).toMatchObject({ name: 'My flat', thumbnailUrl: null, hasPlan: false });
    expect(bundle.rev).toBe(1);
    expect(bundle.plan).toBeNull();
    expect(bundle.viewState).toBeNull();
    expect(bundle.modelAssets).toEqual([]);
    const layouts = Object.values(bundle.doc.layouts);
    expect(layouts).toHaveLength(1);
    expect(layouts[0]?.name).toBe('Layout 1');
    expect(bundle.doc.walls).toEqual({});
  });

  it('lists projects most recently updated first', async () => {
    const a = await createProject(s.app, 'list-a');
    await new Promise((r) => setTimeout(r, 5));
    const b = await createProject(s.app, 'list-b');
    await new Promise((r) => setTimeout(r, 5));
    await send('PATCH', `/api/projects/${a.project.id}`, { name: 'list-a renamed' });

    const list = (await get('/api/projects')).json() as { projects: ProjectSummary[] };
    const ids = list.projects.map((p) => p.id);
    expect(ids.indexOf(a.project.id)).toBeLessThan(ids.indexOf(b.project.id));
    const sorted = [...list.projects].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
    expect(list.projects.map((p) => p.id)).toEqual(sorted.map((p) => p.id));
    expect(list.projects.find((p) => p.id === a.project.id)?.name).toBe('list-a renamed');
  });

  it('returns a stored project and 404s for an unknown one', async () => {
    const created = await createProject(s.app);
    const res = await get(`/api/projects/${created.project.id}`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as ProjectBundle).doc).toEqual(created.doc);

    const missing = await get(`/api/projects/${uuid()}`);
    expect(missing.statusCode).toBe(404);
    expect(errorOf(missing).code).toBe('NOT_FOUND');
  });

  it('rejects ids that are not UUIDs with 400', async () => {
    const res = await get('/api/projects/not-a-uuid');
    expect(res.statusCode).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_FAILED');
  });

  it('validates names on create and rename', async () => {
    for (const body of [{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(81) }, { name: 5 }, undefined]) {
      const res = await send('POST', '/api/projects', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    }
    const created = await createProject(s.app);
    expect((await send('PATCH', `/api/projects/${created.project.id}`, { name: '' })).statusCode).toBe(400);
  });

  it('answers malformed JSON with 400 VALIDATION_FAILED', async () => {
    const res = await s.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { 'content-type': 'application/json' },
      payload: '{nope',
    });
    expect(res.statusCode).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_FAILED');
  });

  it('renames a project and bumps updatedAt', async () => {
    const created = await createProject(s.app, 'before');
    await new Promise((r) => setTimeout(r, 5));
    const res = await send('PATCH', `/api/projects/${created.project.id}`, { name: 'after' });
    expect(res.statusCode).toBe(200);
    const summary = res.json() as ProjectSummary;
    expect(summary.name).toBe('after');
    expect(summary.updatedAt > created.project.updatedAt).toBe(true);
    expect((await send('PATCH', `/api/projects/${uuid()}`, { name: 'x' })).statusCode).toBe(404);
  });

  it('deletes a project and 404s afterwards', async () => {
    const created = await createProject(s.app);
    const res = await send('DELETE', `/api/projects/${created.project.id}`);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
    expect((await get(`/api/projects/${created.project.id}`)).statusCode).toBe(404);
    expect((await send('DELETE', `/api/projects/${created.project.id}`)).statusCode).toBe(404);
  });
});

describe('PUT /doc', () => {
  it('saves the document, increments rev and reports overwroteNewer', async () => {
    const created = await createProject(s.app);
    const layoutId = Object.keys(created.doc.layouts)[0] as string;
    const doc = withPlacements(created.doc, placement(layoutId));

    const first = await send('PUT', `/api/projects/${created.project.id}/doc`, { baseRev: 1, doc });
    expect(first.statusCode).toBe(200);
    const r1 = first.json() as SaveDocResponse;
    expect(r1).toMatchObject({ rev: 2, overwroteNewer: false });
    expect(typeof r1.updatedAt).toBe('string');

    const second = await send('PUT', `/api/projects/${created.project.id}/doc`, { baseRev: 2, doc });
    expect((second.json() as SaveDocResponse).rev).toBe(3);

    // A stale client: last write wins, but it is told it overwrote something newer.
    const stale = await send('PUT', `/api/projects/${created.project.id}/doc`, { baseRev: 1, doc: created.doc });
    expect(stale.json()).toMatchObject({ rev: 4, overwroteNewer: true });

    const reloaded = (await get(`/api/projects/${created.project.id}`)).json() as ProjectBundle;
    expect(reloaded.rev).toBe(4);
    expect(reloaded.doc).toEqual(created.doc);
  });

  it('bumps updatedAt on save', async () => {
    const created = await createProject(s.app);
    await new Promise((r) => setTimeout(r, 5));
    const res = await send('PUT', `/api/projects/${created.project.id}/doc`, { baseRev: 1, doc: created.doc });
    expect((res.json() as SaveDocResponse).updatedAt > created.project.updatedAt).toBe(true);
  });

  it('rejects invalid documents with 400 and the offending path', async () => {
    const created = await createProject(s.app);
    const url = `/api/projects/${created.project.id}/doc`;
    const layoutId = Object.keys(created.doc.layouts)[0] as string;

    const cases: { doc: unknown; path: string }[] = [
      {
        doc: {
          ...created.doc,
          openings: {
            o: {
              id: 'o',
              wallId: 'nope',
              type: 'door',
              status: 'confirmed',
              offsetCm: 10,
              widthCm: 90,
              heightCm: 205,
              sillCm: 0,
              hinge: 'start',
              swing: 'left',
              guessedType: null,
            },
          },
        },
        path: 'doc.openings.o.wallId',
      },
      { doc: withPlacements(created.doc, placement('missing-layout')), path: 'doc.placements' },
      { doc: { ...created.doc, layouts: {} }, path: 'doc.layouts' },
      { doc: withPlacements(created.doc, placement(layoutId, { xCm: 1e9 })), path: 'doc.placements' },
      { doc: { ...created.doc, schemaVersion: 99 }, path: 'doc.schemaVersion' },
      {
        doc: {
          ...created.doc,
          walls: {
            w: {
              id: 'w',
              a: { x: 0, y: 0 },
              b: { x: 0.5, y: 0 },
              thicknessCm: 12,
              heightCm: 260,
              source: 'manual',
              confidence: null,
              detectionRunId: null,
            },
          },
        },
        path: 'doc.walls.w.b',
      },
    ];
    for (const c of cases) {
      const res = await send('PUT', url, { baseRev: 1, doc: c.doc });
      expect(res.statusCode, c.path).toBe(400);
      const err = errorOf(res);
      expect(err.code).toBe('VALIDATION_FAILED');
      expect((err.details as { path: string }[]).some((d) => d.path.startsWith(c.path))).toBe(true);
    }
    // nothing was saved
    expect(((await get(`/api/projects/${created.project.id}`)).json() as ProjectBundle).rev).toBe(1);
  });

  it('rejects a missing or negative baseRev, a non-object body and non-JSON content', async () => {
    const created = await createProject(s.app);
    const url = `/api/projects/${created.project.id}/doc`;
    for (const body of [{ doc: created.doc }, { baseRev: -1, doc: created.doc }, { baseRev: 1 }, [], undefined]) {
      expect((await send('PUT', url, body)).statusCode).toBe(400);
    }
    const text = await s.app.inject({
      method: 'PUT',
      url,
      headers: { 'content-type': 'application/xml' },
      payload: 'x',
    });
    expect(text.statusCode).toBe(415);
    expect(errorOf(text).code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('rejects a document above the JSON body limit with 413', async () => {
    const created = await createProject(s.app);
    const layoutId = Object.keys(created.doc.layouts)[0] as string;
    const many = Array.from({ length: 800 }, () => placement(layoutId));
    const res = await send('PUT', `/api/projects/${created.project.id}/doc`, {
      baseRev: 1,
      doc: withPlacements(created.doc, ...many),
    });
    expect(res.statusCode).toBe(413);
    expect(errorOf(res).code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('answers 404 for a project that was deleted', async () => {
    const created = await createProject(s.app);
    await send('DELETE', `/api/projects/${created.project.id}`);
    const res = await send('PUT', `/api/projects/${created.project.id}/doc`, { baseRev: 1, doc: created.doc });
    expect(res.statusCode).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
  });

  it('migrates documents on read', async () => {
    const created = await createProject(s.app);
    const doc = createDefaultDoc({ layoutId: uuid(), createdAt: new Date().toISOString() });
    await send('PUT', `/api/projects/${created.project.id}/doc`, { baseRev: 1, doc });
    const reloaded = (await get(`/api/projects/${created.project.id}`)).json() as ProjectBundle;
    expect(reloaded.doc.schemaVersion).toBe(1);
  });
});

describe('PUT /view-state', () => {
  it('stores the view state without touching updatedAt or rev', async () => {
    const created = await createProject(s.app);
    await new Promise((r) => setTimeout(r, 5));
    const res = await send('PUT', `/api/projects/${created.project.id}/view-state`, { viewState });
    expect(res.statusCode).toBe(204);
    const reloaded = (await get(`/api/projects/${created.project.id}`)).json() as ProjectBundle;
    expect(reloaded.viewState).toEqual(viewState);
    expect(reloaded.project.updatedAt).toBe(created.project.updatedAt);
    expect(reloaded.rev).toBe(1);
  });

  it('validates the body and 404s for unknown projects', async () => {
    const created = await createProject(s.app);
    const url = `/api/projects/${created.project.id}/view-state`;
    expect((await send('PUT', url, { viewState: { ...viewState, viewMode: 'wide' } })).statusCode).toBe(400);
    expect((await send('PUT', url, {})).statusCode).toBe(400);
    expect((await send('PUT', `/api/projects/${uuid()}/view-state`, { viewState })).statusCode).toBe(404);
  });
});

describe('detection runs', () => {
  const run = {
    params: {
      roiPx: { x: 0, y: 0, width: 100, height: 80 },
      colorSamples: [[10, 10, 10]],
      sensitivity: 0,
      minThicknessCm: 5,
      maxThicknessCm: 40,
      style: 'auto',
    },
    outcome: 'good',
    coverage: 0.93,
    durationMs: 812.4,
    wallCount: 14,
  };

  it('records a run', async () => {
    const created = await createProject(s.app);
    const res = await send('POST', `/api/projects/${created.project.id}/detection-runs`, run);
    expect(res.statusCode).toBe(201);
    expect(typeof (res.json() as { id: string }).id).toBe('string');
  });

  it('rejects invalid runs and unknown projects', async () => {
    const created = await createProject(s.app);
    const url = `/api/projects/${created.project.id}/detection-runs`;
    expect((await send('POST', url, { ...run, outcome: 'great' })).statusCode).toBe(400);
    expect((await send('POST', url, { ...run, durationMs: -1 })).statusCode).toBe(400);
    expect((await send('POST', url, { ...run, params: { ...run.params, sensitivity: 5 } })).statusCode).toBe(400);
    expect((await send('POST', `/api/projects/${uuid()}/detection-runs`, run)).statusCode).toBe(404);
  });
});

describe('app settings', () => {
  it('returns defaults, then stores and returns what was put', async () => {
    const initial = await get('/api/settings');
    expect(initial.json()).toEqual({ snapping: true, grid: false, splitRatio: 0.5 });
    const put = await send('PUT', '/api/settings', { snapping: false, grid: true, splitRatio: 0.3 });
    expect(put.json()).toEqual({ snapping: false, grid: true, splitRatio: 0.3 });
    expect((await get('/api/settings')).json()).toEqual({ snapping: false, grid: true, splitRatio: 0.3 });
  });

  it('rejects invalid settings', async () => {
    expect((await send('PUT', '/api/settings', { snapping: 'yes', grid: true, splitRatio: 0.3 })).statusCode).toBe(400);
    expect((await send('PUT', '/api/settings', { snapping: true, grid: true, splitRatio: 7 })).statusCode).toBe(400);
  });
});

describe('error model', () => {
  it('answers unknown routes with a JSON 404', async () => {
    const res = await get('/api/nope');
    expect(res.statusCode).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
  });

  it('answers a wrong method with a JSON 404', async () => {
    const res = await send('DELETE', '/api/settings');
    expect(res.statusCode).toBe(404);
    expect(errorOf(res).code).toBe('NOT_FOUND');
  });

  it('never leaks internal errors', async () => {
    const created = await createProject(s.app);
    // Corrupt the stored doc behind the API's back: the GET fails with a generic 500.
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(`${s.dataDir}/app.db`);
    db.prepare("UPDATE projects SET doc = '[]' WHERE id = ?").run(created.project.id);
    db.close();
    const res = await get(`/api/projects/${created.project.id}`);
    expect(res.statusCode).toBe(500);
    expect(errorOf(res)).toEqual({ code: 'INTERNAL', message: 'Internal server error.' });
  });
});
