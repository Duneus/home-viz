// @vitest-environment jsdom
import { createDefaultDoc, DEFAULT_VIEW_STATE } from '@hvm/domain';
import type { ProjectBundle } from '@hvm/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPlanFileDropHandler } from '../src/plan2d/planFileDrop';
import { getToasts } from '../src/ui/toastStore';
import { classifyLoadError } from '../src/workspace/useProject';
import { WorkspaceScreen } from '../src/workspace/WorkspaceScreen';

class FakeResizeObserver {
  constructor(private cb: () => void) {}
  observe() {
    this.cb();
  }
  disconnect() {}
}

const bundle = (over: Partial<ProjectBundle> = {}): ProjectBundle => ({
  project: { id: 'p1', name: 'Flat on Długa', createdAt: 'x', updatedAt: 'x', thumbnailUrl: null, hasPlan: false },
  doc: createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' }),
  rev: 1,
  viewState: { ...DEFAULT_VIEW_STATE, step: 'setup', viewMode: '2d', activeLayoutId: 'layout-1' },
  plan: null,
  modelAssets: [],
  ...over,
});

const respond = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WorkspaceScreen load (A§7.4, plan §5.5)', () => {
  it('opens the project: header, toolbar, step tabs, empty plan state, status bar', async () => {
    vi.stubGlobal('fetch', (url: string) =>
      url.endsWith('/settings') ? respond({ snapping: true, grid: false, splitRatio: 0.5 }) : respond(bundle()),
    );
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    expect(await screen.findByTestId('workspace')).toBeTruthy();
    expect(screen.getByTestId('project-name').textContent).toBe('Flat on Długa');
    expect(screen.getByTestId('toolbar')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Plan setup/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Furnish/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('plan-empty-state').textContent).toContain('Drop a floor plan');
    expect(screen.getByTestId('status-bar')).toBeTruthy();
    expect(screen.getByTestId('save-indicator').textContent).toContain('Saved');
    expect(screen.getByTestId('inspector')).toBeTruthy();
    expect(screen.queryByTestId('view3d')).toBeNull(); // 2D mode
    expect(document.title).toBe('Flat on Długa - Home Viz Maker');
  });

  it('Split mode mounts the 3D view next to the plan', async () => {
    vi.stubGlobal('fetch', () =>
      respond(bundle({ viewState: { ...DEFAULT_VIEW_STATE, viewMode: 'split', activeLayoutId: 'layout-1' } })),
    );
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    expect(await screen.findByTestId('split-pane')).toBeTruthy();
    expect(screen.getByTestId('plan-view')).toBeTruthy();
    expect(screen.getByTestId('view3d')).toBeTruthy();
    await userEvent.setup().click(screen.getByTestId('view-mode-3d'));
    await waitFor(() => expect(screen.queryByTestId('plan-view')).toBeNull());
  });

  it('?compare=a,b replaces the canvas', async () => {
    vi.stubGlobal('fetch', () => respond(bundle()));
    render(<WorkspaceScreen projectId="p1" compare={['a', 'b']} />);
    await screen.findByTestId('workspace');
    expect(screen.queryByTestId('plan-view')).toBeNull();
  });

  it('a project that does not exist shows the 404 page with a way back', async () => {
    vi.stubGlobal('fetch', () => respond({ error: { code: 'NOT_FOUND', message: 'Project not found' } }, 404));
    render(<WorkspaceScreen projectId="gone" compare={null} />);
    expect((await screen.findByTestId('workspace-not-found')).textContent).toContain('This project no longer exists');
    expect(screen.getByRole('button', { name: 'Back to projects' })).toBeTruthy();
  });

  it('an unreachable server shows the full-page message and Retry loads the project', async () => {
    let up = false;
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/settings')) return respond({ snapping: true, grid: false, splitRatio: 0.5 });
      return up ? respond(bundle()) : Promise.reject(new TypeError('Failed to fetch'));
    });
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    expect(await screen.findByTestId('server-unreachable')).toBeTruthy();
    up = true;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('workspace')).toBeTruthy();
  });

  it('other failures show a retryable error', async () => {
    vi.stubGlobal('fetch', () => respond({ error: { code: 'INTERNAL', message: 'boom' } }, 500));
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    expect(await screen.findByTestId('workspace-error')).toBeTruthy();
  });

  it('a project without a plan: Browse reports that importing is not there yet instead of failing silently', async () => {
    vi.stubGlobal('fetch', () => respond(bundle()));
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    await screen.findByTestId('plan-empty-state');
    await userEvent.setup().click(screen.getByRole('button', { name: /Browse/ }));
    await waitFor(() => expect(getToasts().map((t) => t.message)).toContain('Import plan is not available yet.'));
  });

  it('hands a dropped plan file to the import flow once it registers a handler', async () => {
    vi.stubGlobal('fetch', () => respond(bundle()));
    const received: File[] = [];
    const off = setPlanFileDropHandler((f) => received.push(f));
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    const view = await screen.findByTestId('plan-view');
    const file = new File(['x'], 'plan.png', { type: 'image/png' });
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(drop, { dataTransfer: { files: [file], types: ['Files'] } });
    view.dispatchEvent(drop);
    expect(received).toEqual([file]);
    expect(drop.defaultPrevented).toBe(true); // the browser must not navigate to the file
    off();
  });
});

describe('classifyLoadError', () => {
  it('404 = not found, no status = unreachable, anything else = error', () => {
    expect(classifyLoadError({ status: 404 })).toEqual({ status: 'not-found' });
    expect(classifyLoadError(new TypeError('Failed to fetch'))).toEqual({ status: 'unreachable' });
    expect(classifyLoadError(Object.assign(new Error('bad'), { status: 500 }))).toEqual({
      status: 'error',
      message: 'bad',
    });
  });
});
