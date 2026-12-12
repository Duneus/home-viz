// @vitest-environment jsdom
import { createDefaultDoc } from '@hvm/domain';
import type { PlanFileDto } from '@hvm/shared';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportError } from '../../src/import/planImport';
import { dropPlanFile } from '../../src/plan2d/planFileDrop';
import { type AppStoreApi, AppStoreProvider, createAppStore } from '../../src/store/store';

const prepareImageInWorker = vi.hoisted(() => vi.fn());
vi.mock('../../src/import/prepareClient', () => ({
  prepareImageInWorker,
  UNREADABLE_IMAGE: "This image couldn't be read.",
}));
const { ImportPlanFlow } = await import('../../src/import/ImportPlanFlow');
const { takePendingImport, startImportFromHome } = await import('../../src/import/startImportFromHome');

const planDto = (over: Partial<PlanFileDto> = {}): PlanFileDto => ({
  id: 'plan-new',
  originalName: 'flat.png',
  mime: 'image/png',
  sizeBytes: 100,
  originalUrl: '/api/files/plans/new.png',
  rasterUrl: '/api/files/plans/new.png',
  widthPx: 1600,
  heightPx: 1000,
  originalWidthPx: 1600,
  originalHeightPx: 1000,
  pdfPageCount: null,
  downscaled: false,
  ...over,
});

function pngFile(name = 'flat.png', width = 1600, height = 1000): File {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new File([bytes], name, { type: 'image/png' });
}

const prepared = (over: Record<string, unknown> = {}) => ({
  type: 'prepared',
  reqId: 1,
  widthPx: 1600,
  heightPx: 1000,
  originalWidthPx: 1600,
  originalHeightPx: 1000,
  downscaled: false,
  rasterPng: null,
  thumbPng: new Blob(['t']),
  preview: { close: vi.fn(), width: 10, height: 10 },
  ...over,
});

function makeProject(over: { plan?: PlanFileDto | null; calibrated?: boolean } = {}): AppStoreApi {
  const doc = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });
  if (over.calibrated) doc.calibration = { p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 }, lengthCm: 500 };
  return createAppStore({
    projectId: 'proj-1',
    doc,
    view: {
      step: 'setup',
      viewMode: '2d',
      activeLayoutId: 'layout-1',
      camera2D: null,
      camera3D: null,
      planHidden: false,
    },
    plan: over.plan ?? null,
    modelAssets: [],
  });
}

let uploads: FormData[];
beforeEach(() => {
  uploads = [];
  prepareImageInWorker.mockReset();
  prepareImageInWorker.mockResolvedValue(prepared());
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    uploads.push(init.body as FormData);
    return new Response(JSON.stringify(planDto()), { status: 201, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(store: AppStoreApi) {
  return render(
    <AppStoreProvider store={store}>
      <ImportPlanFlow />
    </AppStoreProvider>,
  );
}

describe('ImportPlanFlow', () => {
  it('a dropped image: prepared, uploaded (meta first), shown fitted, and the Calibrate tool is ready', async () => {
    const store = makeProject();
    mount(store);
    act(() => void dropPlanFile(pngFile()));
    await waitFor(() => expect(store.getState().plan?.id).toBe('plan-new'));
    expect(prepareImageInWorker).toHaveBeenCalledTimes(1);
    expect([...(uploads[0] as FormData).keys()]).toEqual(['meta', 'original', 'thumb']);
    const s = store.getState();
    expect(s.view.camera2D).toBeNull(); // refit for the new plan
    expect(s.tool).toBe('calibrate');
    expect(s.detectionUi.draftParams.roiPx).toEqual({ x: 0, y: 0, width: 1600, height: 1000 });
    expect(s.toasts).toEqual([]); // an ordinary import needs no toast: the plan appearing is the answer
    expect(screen.queryByTestId('import-progress')).toBeNull();
  });

  it('a file that is not a plan: the reason is shown inline and nothing is uploaded or stored', async () => {
    const store = makeProject();
    mount(store);
    act(() => void dropPlanFile(new File(['not an image'], 'plan.png')));
    expect((await screen.findByTestId('import-error-message')).textContent).toContain("isn't a supported plan file");
    expect(uploads).toEqual([]);
    expect(store.getState().plan).toBeNull();
    await userEvent.setup().click(screen.getByText('Close'));
    expect(screen.queryByTestId('import-error')).toBeNull();
  });

  it('a corrupt image (the worker cannot decode it): "couldn\'t be read", nothing uploaded', async () => {
    prepareImageInWorker.mockRejectedValue(new ImportError('unreadable', "This image couldn't be read."));
    const store = makeProject();
    mount(store);
    act(() => void dropPlanFile(pngFile('truncated.png')));
    expect((await screen.findByTestId('import-error-message')).textContent).toBe("This image couldn't be read.");
    expect(uploads).toEqual([]);
    expect(store.getState().plan).toBeNull();
  });

  it('an upload the server refuses is shown with the server text', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'FILE_INVALID', message: 'The image has more than 150 megapixels.' } }),
          {
            status: 422,
            headers: { 'content-type': 'application/json' },
          },
        ),
    );
    const store = makeProject();
    mount(store);
    act(() => void dropPlanFile(pngFile()));
    expect((await screen.findByTestId('import-error-message')).textContent).toContain('150 megapixels');
    expect(store.getState().plan).toBeNull();
  });

  it('replacing the plan before the scale is set asks once, then replaces', async () => {
    const store = makeProject({ plan: planDto({ id: 'plan-old', originalName: 'wrong.png' }) });
    mount(store);
    act(() => void dropPlanFile(pngFile('right.png')));
    const confirm = await screen.findByTestId('import-replace');
    expect(confirm.textContent).toContain('right.png');
    expect(uploads).toEqual([]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Replace plan' }));
    await waitFor(() => expect(store.getState().plan?.id).toBe('plan-new'));
    expect(uploads).toHaveLength(1);
    expect(store.getState().toasts.at(-1)?.text).toBe('Plan replaced.');
  });

  it('once the scale is set the plan cannot be replaced: a toast explains, nothing happens', () => {
    const store = makeProject({ plan: planDto({ id: 'plan-old' }), calibrated: true });
    mount(store);
    act(() => void dropPlanFile(pngFile()));
    expect(store.getState().toasts.at(-1)?.text).toContain("can't be replaced");
    expect(screen.queryByTestId('import-replace')).toBeNull();
    expect(uploads).toEqual([]);
    expect(store.getState().plan?.id).toBe('plan-old');
  });

  it('picks up the file Home handed over for this project', async () => {
    const file = pngFile('Home plan.png');
    await startImportFromHome(file, { createProject: async () => ({ id: 'proj-1' }), navigate: () => {} });
    const store = makeProject();
    mount(store);
    await waitFor(() => expect(store.getState().plan?.id).toBe('plan-new'));
    expect(takePendingImport('proj-1')).toBeNull();
  });

  it('tells about a low resolution and a multi-page PDF after the import', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify(planDto({ widthPx: 600, heightPx: 400, pdfPageCount: 3 })), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const store = makeProject();
    mount(store);
    act(() => void dropPlanFile(pngFile()));
    await waitFor(() => expect(store.getState().plan).not.toBeNull());
    const toast = store.getState().toasts.at(-1);
    expect(toast?.text).toContain('Using page 1 of 3.');
    expect(toast?.text).toContain('Low resolution');
    expect(toast?.kind).toBe('warning');
  });
});
