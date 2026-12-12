import type { Id } from '@hvm/domain';
import { type AnchorHTMLAttributes, type MouseEvent, type ReactNode, useMemo, useSyncExternalStore } from 'react';
import { HomeScreen } from './home/HomeScreen';
import { confirmLeave } from './store/navigationGuard';
import { Button } from './ui/Button';
import { Compass } from './ui/icons';
import { PageMessage } from './ui/PageMessage';
import { Fixture3DPage } from './view3d/dev/Fixture3DPage';
import { WorkspaceScreen } from './workspace/WorkspaceScreen';

/* ------------------------------------------------------------------------------------------------------------
 * A 2-screen router (A§1.3): routes '/', '/p/:projectId', '/p/:projectId?compare=a,b', '/dev/3d?fixture=name'.
 * Every navigation OUT of a workspace (links, navigate(), browser back/forward) awaits `confirmLeave()`.
 * ---------------------------------------------------------------------------------------------------------- */

export type Route =
  | { name: 'home' }
  | { name: 'workspace'; projectId: Id; compare: [Id, Id] | null }
  | { name: 'dev3d'; fixture: string }
  | { name: 'notFound'; path: string };

const ID_RE = /^[A-Za-z0-9_-]+$/;
const DEFAULT_FIXTURE = 'apartment';

/** Pure: `/p/abc?compare=l1,l2` -> workspace route. A malformed `compare` is ignored rather than rejected. */
export function parseRoute(href: string): Route {
  const url = new URL(href, 'http://hvm.local');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'home' };
  if (path === '/dev/3d') return { name: 'dev3d', fixture: url.searchParams.get('fixture') || DEFAULT_FIXTURE };
  const m = /^\/p\/([^/]+)$/.exec(path);
  if (m?.[1] && ID_RE.test(m[1])) {
    const ids = (url.searchParams.get('compare') ?? '').split(',');
    const [a, b] = ids;
    const compare = ids.length === 2 && a && b && ID_RE.test(a) && ID_RE.test(b) ? ([a, b] as [Id, Id]) : null;
    return { name: 'workspace', projectId: m[1], compare };
  }
  return { name: 'notFound', path };
}

/** True when going from `from` to `to` leaves the open workspace (a different project counts as leaving). */
export function isLeavingWorkspace(from: Route, to: Route): boolean {
  return from.name === 'workspace' && !(to.name === 'workspace' && to.projectId === from.projectId);
}

/* ---- Location store ---- */

interface HistoryState {
  idx: number;
}

const currentHref = () => `${window.location.pathname}${window.location.search}`;
const stateIdx = (state: unknown): number | null =>
  typeof state === 'object' && state !== null && typeof (state as HistoryState).idx === 'number'
    ? (state as HistoryState).idx
    : null;

let href = typeof window === 'undefined' ? '/' : currentHref();
let idx = 0;
let ignorePops = 0;
let installed = false;
const listeners = new Set<() => void>();

function setHref(next: string): void {
  if (next === href) return;
  href = next;
  for (const l of listeners) l();
}

async function onPopState(event: PopStateEvent): Promise<void> {
  if (ignorePops > 0) {
    ignorePops--;
    return;
  }
  const next = currentHref();
  const nextIdx = stateIdx(event.state) ?? 0;
  if (next === href) {
    idx = nextIdx;
    return;
  }
  if (isLeavingWorkspace(parseRoute(href), parseRoute(next)) && !(await confirmLeave())) {
    // The browser already moved: undo that, staying on the workspace.
    if (nextIdx !== idx) {
      ignorePops++;
      history.go(idx - nextIdx);
    } else {
      history.pushState({ idx } satisfies HistoryState, '', href);
    }
    return;
  }
  idx = nextIdx;
  setHref(next);
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  idx = stateIdx(history.state) ?? 0;
  if (stateIdx(history.state) === null) history.replaceState({ idx } satisfies HistoryState, '');
  href = currentHref();
  window.addEventListener('popstate', (e) => void onPopState(e));
}

function subscribe(listener: () => void): () => void {
  install();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let navigationSeq = 0;

/**
 * Programmatic navigation. Resolves true when the app is now at `to`, false when the user (or a failed save)
 * kept them on the workspace. Concurrent calls: the latest wins.
 */
export async function navigate(to: string, opts: { replace?: boolean } = {}): Promise<boolean> {
  install();
  const target = new URL(to, window.location.origin);
  if (target.origin !== window.location.origin) {
    window.location.assign(target.href); // leaving the app entirely
    return true;
  }
  const next = `${target.pathname}${target.search}`;
  if (next === href) return true;
  const seq = ++navigationSeq;
  if (isLeavingWorkspace(parseRoute(href), parseRoute(next)) && !(await confirmLeave())) return false;
  if (seq !== navigationSeq) return false;
  if (opts.replace) {
    history.replaceState({ idx } satisfies HistoryState, '', next);
  } else {
    idx += 1;
    history.pushState({ idx } satisfies HistoryState, '', next);
  }
  setHref(next);
  return true;
}

/** The current route, re-rendering on navigation. */
export function useRoute(): Route {
  const current = useSyncExternalStore(
    subscribe,
    () => href,
    () => '/',
  );
  return useMemo(() => parseRoute(current), [current]);
}

/* ---- Link ---- */

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  replace?: boolean;
}

/** An `<a>` that navigates in-app (through the leave guard); modified clicks keep the browser's behaviour. */
export function Link({ to, replace, onClick, children, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (rest.target && rest.target !== '_self') return;
    e.preventDefault();
    void navigate(to, { replace });
  };
  return (
    <a {...rest} href={to} onClick={handle}>
      {children}
    </a>
  );
}

/* ---- Route table ---- */

export function AppRoutes(): ReactNode {
  const route = useRoute();
  switch (route.name) {
    case 'home':
      return <HomeScreen />;
    case 'workspace':
      return <WorkspaceScreen key={route.projectId} projectId={route.projectId} compare={route.compare} />;
    case 'dev3d':
      return <Fixture3DPage fixture={route.fixture} />;
    case 'notFound':
      return <NotFound path={route.path} />;
  }
}

function NotFound({ path }: { path: string }) {
  return (
    <PageMessage
      icon={<Compass size={32} aria-hidden="true" />}
      title="Page not found"
      testId="not-found"
      actions={
        <Button variant="primary" onClick={() => void navigate('/')}>
          Back to projects
        </Button>
      }
    >
      There is nothing at <code>{path}</code>.
    </PageMessage>
  );
}
