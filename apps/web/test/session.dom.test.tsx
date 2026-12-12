// @vitest-environment jsdom
import { DEFAULT_APP_SETTINGS, type ViewState } from '@hvm/domain';
import type { ProjectBundle, SaveDocRequest } from '@hvm/shared';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { globalStore } from '../src/store/globalStore';
import { closeProject, loadProject } from '../src/store/loadProject';
import { confirmLeave } from '../src/store/navigationGuard';
import { createDebouncedPusher } from '../src/store/persist';
import type { ProjectApi } from '../src/store/projectApi';
import { registerRasterLoader, startRasterLoad } from '../src/store/rasterLoader';
import type { RasterHandle } from '../src/store/store';
import { baseDoc, makeStore, setPose } from './support/stubOps';

const MODEL = { id: 'm1', originalName: 'sofa.glb' } as unknown as ProjectBundle['modelAssets'][number];

function fakeApi(over: Partial<ProjectApi> = {}) {
  const puts: SaveDocRequest[] = [];
  const views: ViewState[] = [];
  const settings: unknown[] = [];
  const bundle: ProjectBundle = {
    project: { id: 'proj-1', name: 'P', createdAt: 'x', updatedAt: 'x', thumbnailUrl: null, hasPlan: false },
    doc: baseDoc(),
    rev: 7,
    viewState: {
      step: 'furnish',
      viewMode: 'split',
      activeLayoutId: 'layout-2',
      camera2D: null,
      camera3D: null,
      planHidden: false,
    },
    plan: null,
    modelAssets: [MODEL],
  };
  const api: ProjectApi = {
    getProject: vi.fn(async () => bundle),
    putDoc: vi.fn(async (_id, req) => {
      puts.push(req);
      return { rev: req.baseRev + 1, updatedAt: 'x', overwroteNewer: false };
    }),
    putViewState: vi.fn(async (_id, v) => {
      views.push(v);
    }),
    getSettings: vi.fn(async () => ({ snapping: false, grid: true, splitRatio: 0.3 })),
    putSettings: vi.fn(async (s) => {
      settings.push(s);
    }),
    ...over,
  };
  return { api, puts, views, settings, bundle };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('loadProject', () => {
  it('builds the store from the bundle: migrated doc, view state, modelAssets, settings', async () => {
    const { api } = fakeApi();
    const store = await loadProject('proj-1', { api });
    const s = store.getState();
    expect(s.doc).toEqual(baseDoc());
    expect(s.view).toMatchObject({ step: 'furnish', viewMode: 'split', activeLayoutId: 'layout-2' });
    expect(Object.keys(s.modelAssets)).toEqual(['m1']);
    expect(s.rasterStatus).toBe('none');
    await vi.advanceTimersByTimeAsync(0);
    expect(globalStore.getState().settings).toEqual({ snapping: false, grid: true, splitRatio: 0.3 });
    closeProject(store);
    globalStore.setState({ settings: DEFAULT_APP_SETTINGS });
  });

  it('a project without saved view state starts from the defaults', async () => {
    const { api, bundle } = fakeApi();
    bundle.viewState = null;
    const store = await loadProject('proj-1', { api });
    expect(store.getState().view).toMatchObject({ step: 'setup', viewMode: 'split', activeLayoutId: 'layout-1' });
    closeProject(store);
  });

  it('propagates a 404 from the API', async () => {
    const { api } = fakeApi({
      getProject: vi.fn(async () => Promise.reject(new ApiError('http', 'gone', 404, 'NOT_FOUND'))),
    });
    await expect(loadProject('nope', { api })).rejects.toMatchObject({ status: 404 });
  });

  it('autosaves a committed change within 1 s, with the loaded rev, and not a gesture preview', async () => {
    const { api, puts } = fakeApi();
    const store = await loadProject('proj-1', { api });
    store.getState().beginGesture({ kind: 'item-drag', label: 'm', subjectIds: ['p1'] });
    store.getState().updateGesture(setPose('p1', 9, 9));
    await vi.advanceTimersByTimeAsync(2000);
    expect(puts).toHaveLength(0);
    store.getState().commitGesture();
    expect(store.getState().save.status).toBe('saving');
    await vi.advanceTimersByTimeAsync(1000);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.baseRev).toBe(7);
    expect(puts[0]?.doc.placements.p1?.xCm).toBe(9);
    expect(store.getState().save).toMatchObject({ status: 'saved', dirty: false });
    closeProject(store);
  });

  it('persists view-state changes after 1 s, debounced', async () => {
    const { api, views } = fakeApi();
    const store = await loadProject('proj-1', { api });
    store.getState().setViewMode('3d');
    store.getState().setCamera2D({ cx: 1, cy: 2, zoom: 3 });
    await vi.advanceTimersByTimeAsync(999);
    expect(views).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ viewMode: '3d', camera2D: { cx: 1, cy: 2, zoom: 3 } });
    closeProject(store);
  });

  it('shows a persistent "Changes can\'t be saved" toast on a 422 and clears it once saved', async () => {
    let fail = true;
    const { api } = fakeApi({
      putDoc: vi.fn(async (_id, req) => {
        if (fail) throw new ApiError('http', 'bad doc at placements.p1.xCm', 422, 'VALIDATION_FAILED');
        return { rev: req.baseRev + 1, updatedAt: 'x', overwroteNewer: false };
      }),
    });
    const store = await loadProject('proj-1', { api });
    store.getState().execute('Move item', setPose('p1', 9, 9));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState().save.status).toBe('error');
    const toast = store.getState().toasts.find((t) => t.text === "Changes can't be saved");
    expect(toast).toMatchObject({ kind: 'error', ttlMs: 0 });
    expect(toast?.action?.label).toBe('Copy diagnostics');
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    toast?.action?.run();
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain('bad doc at placements.p1.xCm');
    expect(text).toContain('Move item');
    fail = false;
    store.getState().execute('Move again', setPose('p1', 10, 10));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState().save.status).toBe('saved');
    expect(store.getState().toasts).toEqual([]);
    closeProject(store);
  });

  it('a 404 on save sets fatal not-found for the banner and no toast', async () => {
    const { api } = fakeApi({
      putDoc: vi.fn(async () => Promise.reject(new ApiError('http', 'gone', 404, 'NOT_FOUND'))),
    });
    const store = await loadProject('proj-1', { api });
    store.getState().execute('x', setPose('p1', 9, 9));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState().save).toMatchObject({ status: 'error', fatal: 'not-found' });
    expect(store.getState().toasts).toEqual([]);
    closeProject(store);
  });

  it('registers the store test hooks; mutateDoc is one validated step', async () => {
    const { api } = fakeApi();
    const store = await loadProject('proj-1', { api });
    const hvm = (globalThis as unknown as { __hvm: Record<string, (...a: unknown[]) => unknown> }).__hvm;
    expect(hvm.getState?.()).toBe(store.getState());
    expect(hvm.getDoc?.()).toBe(store.getState().doc);
    const out = hvm.mutateDoc?.('Seed', (d: unknown) => {
      (d as { settings: { floorColor: string } }).settings.floorColor = '#123456';
      return 'ok';
    });
    expect(out).toBe('ok');
    expect(store.getState().history.past.map((h) => h.label)).toEqual(['Seed']);
    expect(() =>
      hvm.mutateDoc?.('Bad', (d: unknown) => {
        (d as { settings: { floorColor: string } }).settings.floorColor = 'red';
      }),
    ).toThrow(/invalid document/);
    expect(store.getState().history.past).toHaveLength(1);
    closeProject(store);
    expect(hvm.getDoc).toBeUndefined();
  });

  it('opening another project closes the previous session; a superseded load is inert', async () => {
    const { api, puts } = fakeApi();
    const first = await loadProject('proj-1', { api });
    const slow = loadProject('proj-1', { api });
    const second = await loadProject('proj-1', { api });
    const inert = await slow;
    expect(inert).not.toBe(second);
    first.getState().execute('x', setPose('p1', 1, 1)); // closed: nothing listens any more
    inert.getState().execute('x', setPose('p1', 2, 2));
    await vi.advanceTimersByTimeAsync(3000);
    expect(puts).toHaveLength(0);
    second.getState().execute('x', setPose('p1', 3, 3));
    await vi.advanceTimersByTimeAsync(1000);
    expect(puts).toHaveLength(1);
    closeProject(second);
  });

  it('starts the raster load through the registered loader (loading -> ready, or missing)', async () => {
    const plan = { widthPx: 100, heightPx: 80 } as unknown as NonNullable<ProjectBundle['plan']>;
    const { api, bundle } = fakeApi();
    bundle.plan = plan;
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const handle: RasterHandle = {
      widthPx: 100,
      heightPx: 80,
      full: { kind: 'single', bitmap },
      overview: { bitmap, scale: 1 },
      texture: { bitmap, scale: 1 },
    };
    const off = registerRasterLoader(async () => handle);
    const store = await loadProject('proj-1', { api });
    expect(store.getState().detectionUi.draftParams.roiPx).toEqual({ x: 0, y: 0, width: 100, height: 80 });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().rasterStatus).toBe('ready');
    expect(store.getState().raster).toBe(handle);
    off();
    registerRasterLoader(async () => Promise.reject(new Error('404')));
    await startRasterLoad(store);
    expect(store.getState().rasterStatus).toBe('missing');
    expect(store.getState().raster).toBeNull();
    expect(bitmap.close).toHaveBeenCalled(); // the replaced raster was released
    closeProject(store);
  });
});

describe('navigation guard and unload', () => {
  it('lets the user leave when nothing is unsaved', async () => {
    const { api } = fakeApi();
    const store = await loadProject('proj-1', { api });
    const ask = vi.fn(() => false);
    await expect(confirmLeave(ask)).resolves.toBe(true);
    expect(ask).not.toHaveBeenCalled();
    closeProject(store);
  });

  it('flushes unsaved edits before leaving', async () => {
    const { api, puts } = fakeApi();
    const store = await loadProject('proj-1', { api });
    store.getState().execute('x', setPose('p1', 9, 9));
    const ask = vi.fn(() => false);
    await expect(confirmLeave(ask)).resolves.toBe(true);
    expect(puts).toHaveLength(1);
    expect(ask).not.toHaveBeenCalled();
    closeProject(store);
  });

  it('asks "Leave without saving?" when the flush fails and obeys the answer', async () => {
    const { api } = fakeApi({
      putDoc: vi.fn(async () => Promise.reject(new ApiError('http', 'down', 500, null))),
    });
    const store = await loadProject('proj-1', { api });
    store.getState().execute('x', setPose('p1', 9, 9));
    const ask = vi.fn(() => false);
    const pending = confirmLeave(ask);
    await vi.advanceTimersByTimeAsync(10);
    await expect(pending).resolves.toBe(false);
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('Leave without saving?'));
    await expect(confirmLeave(() => true)).resolves.toBe(true);
    closeProject(store);
  });

  it('beforeunload is prevented only while edits are unsaved', async () => {
    const { api } = fakeApi();
    const store = await loadProject('proj-1', { api });
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    store.getState().execute('x', setPose('p1', 9, 9));
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    const saved = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
    closeProject(store);
  });

  it('flushes on visibilitychange to hidden', async () => {
    const { api, puts, views } = fakeApi();
    const store = await loadProject('proj-1', { api });
    store.getState().execute('x', setPose('p1', 9, 9));
    store.getState().setViewMode('3d');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(puts).toHaveLength(1);
    expect(views).toHaveLength(1);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    closeProject(store);
  });
});

describe('debounced pusher', () => {
  const make = (put: (v: number) => Promise<void>) =>
    createDebouncedPusher<number>({
      put,
      delayMs: 1000,
      setTimeout: ((f: () => void, ms: number) => globalThis.setTimeout(f, ms)) as typeof setTimeout,
      clearTimeout: ((h: Parameters<typeof clearTimeout>[0]) => globalThis.clearTimeout(h)) as typeof clearTimeout,
    });

  it('sends only the latest value after the delay and retries once on failure', async () => {
    const calls: number[] = [];
    let failures = 1;
    const p = make(async (v) => {
      calls.push(v);
      if (failures-- > 0) throw new Error('down');
    });
    p.schedule(1);
    p.schedule(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([2]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([2, 2]); // one retry, then it stops
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toEqual([2, 2]);
  });

  it('gives up after the single retry and flushes on dispose', async () => {
    const calls: number[] = [];
    const p = make(async (v) => {
      calls.push(v);
      throw new Error('down');
    });
    p.schedule(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual([1, 1]);
    p.schedule(5);
    p.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.at(-1)).toBe(5);
    p.schedule(6);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).not.toContain(6);
  });
});

describe('sanity', () => {
  it('makeStore works without a session (no autosave, no listeners)', () => {
    const store = makeStore();
    act(() => store.getState().execute('x', setPose('p1', 1, 1)));
    expect(store.getState().docVersion).toBe(1);
  });
});
