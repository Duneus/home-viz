// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const confirmLeave = vi.fn<() => Promise<boolean>>();
vi.mock('../src/store/navigationGuard', () => ({ confirmLeave: () => confirmLeave() }));
vi.mock('../src/home/HomeScreen', () => ({ HomeScreen: () => <div data-testid="home" /> }));
vi.mock('../src/workspace/WorkspaceScreen', () => ({
  WorkspaceScreen: (p: { projectId: string; compare: [string, string] | null }) => (
    <div data-testid="workspace" data-project={p.projectId} data-compare={p.compare?.join('+') ?? ''} />
  ),
}));
vi.mock('../src/view3d/dev/Fixture3DPage', () => ({
  Fixture3DPage: (p: { fixture: string }) => <div data-testid="dev3d" data-fixture={p.fixture} />,
}));

type RouterModule = typeof import('../src/router');

/** Fresh module state (location mirror, listeners) for every test, starting at `start`. */
async function load(start: string): Promise<RouterModule> {
  vi.resetModules();
  window.history.replaceState(null, '', start);
  return import('../src/router');
}

// Every `load()` evaluates a fresh router module that registers its own popstate listener; drop them between tests.
const popstateListeners: EventListener[] = [];

beforeEach(() => {
  confirmLeave.mockReset();
  confirmLeave.mockResolvedValue(true);
  const add = window.addEventListener.bind(window) as typeof window.addEventListener;
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: unknown, options?: unknown) => {
    if (type === 'popstate') popstateListeners.push(listener as EventListener);
    add(type, listener as EventListener, options as AddEventListenerOptions);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const l of popstateListeners.splice(0)) window.removeEventListener('popstate', l);
});

describe('parseRoute', () => {
  it('maps every route of A§7.0', async () => {
    const { parseRoute } = await load('/');
    expect(parseRoute('/')).toEqual({ name: 'home' });
    expect(parseRoute('/p/abc-123')).toEqual({ name: 'workspace', projectId: 'abc-123', compare: null });
    expect(parseRoute('/p/abc?compare=l1,l2')).toEqual({ name: 'workspace', projectId: 'abc', compare: ['l1', 'l2'] });
    expect(parseRoute('/p/abc/')).toEqual({ name: 'workspace', projectId: 'abc', compare: null });
    expect(parseRoute('/dev/3d?fixture=n01')).toEqual({ name: 'dev3d', fixture: 'n01' });
    expect(parseRoute('/dev/3d')).toEqual({ name: 'dev3d', fixture: 'apartment' });
  });

  it('ignores a malformed compare parameter and rejects unknown paths', async () => {
    const { parseRoute } = await load('/');
    expect(parseRoute('/p/abc?compare=only-one')).toMatchObject({ compare: null });
    expect(parseRoute('/p/abc?compare=a,b,c')).toMatchObject({ compare: null });
    expect(parseRoute('/p/abc?compare=,b')).toMatchObject({ compare: null });
    expect(parseRoute('/nope')).toEqual({ name: 'notFound', path: '/nope' });
    expect(parseRoute('/p/a/b')).toEqual({ name: 'notFound', path: '/p/a/b' });
  });

  it('knows when a navigation leaves the workspace', async () => {
    const { isLeavingWorkspace } = await load('/');
    const ws = (projectId: string) => ({ name: 'workspace' as const, projectId, compare: null });
    expect(isLeavingWorkspace(ws('a'), { name: 'home' })).toBe(true);
    expect(isLeavingWorkspace(ws('a'), ws('b'))).toBe(true);
    expect(isLeavingWorkspace(ws('a'), { ...ws('a'), compare: ['x', 'y'] })).toBe(false);
    expect(isLeavingWorkspace({ name: 'home' }, ws('a'))).toBe(false);
  });
});

describe('AppRoutes', () => {
  it('renders each route', async () => {
    const { AppRoutes, navigate } = await load('/');
    render(<AppRoutes />);
    expect(screen.getByTestId('home')).toBeTruthy();

    await act(() => navigate('/p/proj1?compare=a,b'));
    expect(screen.getByTestId('workspace').dataset).toMatchObject({ project: 'proj1', compare: 'a+b' });
    expect(window.location.pathname + window.location.search).toBe('/p/proj1?compare=a,b');

    await act(() => navigate('/dev/3d?fixture=n01'));
    expect(screen.getByTestId('dev3d').dataset.fixture).toBe('n01');
    await act(() => navigate('/missing'));
    expect(screen.getByTestId('not-found')).toBeTruthy();
  });

  it('starts on the URL it was loaded with', async () => {
    const { AppRoutes } = await load('/p/abc');
    render(<AppRoutes />);
    expect(screen.getByTestId('workspace').dataset.project).toBe('abc');
  });
});

describe('leave guard (A§7.4)', () => {
  it('awaits confirmLeave for programmatic navigation out of the workspace, and stays when refused', async () => {
    const { AppRoutes, navigate } = await load('/p/abc');
    render(<AppRoutes />);
    confirmLeave.mockResolvedValueOnce(false);
    expect(await act(() => navigate('/'))).toBe(false);
    expect(screen.getByTestId('workspace')).toBeTruthy();
    expect(window.location.pathname).toBe('/p/abc');

    expect(await act(() => navigate('/'))).toBe(true);
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(confirmLeave).toHaveBeenCalledTimes(2);
  });

  it('does not ask when moving within the same workspace or from Home', async () => {
    const { AppRoutes, navigate } = await load('/');
    render(<AppRoutes />);
    await act(() => navigate('/p/abc'));
    await act(() => navigate('/p/abc?compare=a,b'));
    await act(() => navigate('/p/abc'));
    expect(confirmLeave).not.toHaveBeenCalled();
  });

  it('guards links', async () => {
    const { AppRoutes, Link } = await load('/p/abc');
    render(
      <>
        <AppRoutes />
        <Link to="/">Projects</Link>
      </>,
    );
    confirmLeave.mockResolvedValueOnce(false);
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'Projects' }));
    await waitFor(() => expect(confirmLeave).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('workspace')).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'Projects' }));
    await waitFor(() => expect(screen.getByTestId('home')).toBeTruthy());
  });

  it('browser back out of the workspace is undone when the user stays', async () => {
    const { AppRoutes, navigate } = await load('/');
    render(<AppRoutes />);
    await act(() => navigate('/p/abc'));
    expect(screen.getByTestId('workspace')).toBeTruthy();

    confirmLeave.mockResolvedValueOnce(false);
    window.history.back();
    await waitFor(() => expect(confirmLeave).toHaveBeenCalledTimes(1));
    // The router restores the entry it was on (history.go) before the test reads the URL.
    await waitFor(() => expect(window.location.pathname).toBe('/p/abc'));
    expect(screen.getByTestId('workspace')).toBeTruthy();
  });

  it('browser back out of the workspace proceeds when allowed', async () => {
    const { AppRoutes, navigate } = await load('/');
    render(<AppRoutes />);
    await act(() => navigate('/p/abc'));
    window.history.back();
    await waitFor(() => expect(screen.getByTestId('home')).toBeTruthy());
    expect(confirmLeave).toHaveBeenCalledTimes(1);
  });
});
