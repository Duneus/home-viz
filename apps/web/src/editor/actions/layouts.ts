import {
  createLayout,
  deleteLayout,
  duplicateLayout,
  type Id,
  LAYOUT_NAME_LENGTH_RANGE,
  type Layout,
  type ProjectDoc,
  renameLayout,
} from '@hvm/domain';
import { createStore } from 'zustand/vanilla';
import { getCompareLayouts } from '../../plan2d/layers/diff';
import { reportActionError } from '../../store/errors';
import type { AppStoreApi } from '../../store/store';
import { newId } from './placeItem';
import type { ActionContext, ActionRun } from './types';

/** Layouts in the order the switcher shows them. */
export function sortedLayouts(doc: Pick<ProjectDoc, 'layouts'>): Layout[] {
  return Object.values(doc.layouts).sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1));
}

const nextSortOrder = (doc: ProjectDoc): number =>
  Object.values(doc.layouts).reduce((max, l) => Math.max(max, l.sortOrder), -1) + 1;

/** True when another layout already has this name (the switcher shows layouts by name, so names stay distinct). */
export function layoutNameTaken(doc: ProjectDoc, name: string, exceptId?: Id): boolean {
  const wanted = name.trim().toLowerCase();
  return Object.values(doc.layouts).some((l) => l.id !== exceptId && l.name.toLowerCase() === wanted);
}

/** "Layout 2", the first number not in use. */
export function newLayoutName(doc: ProjectDoc): string {
  for (let n = Object.keys(doc.layouts).length + 1; ; n++) {
    if (!layoutNameTaken(doc, `Layout ${n}`)) return `Layout ${n}`;
  }
}

/** "Living room copy", then "Living room copy 2", ...; kept within the name limit. */
export function copyLayoutName(doc: ProjectDoc, name: string): string {
  const max = LAYOUT_NAME_LENGTH_RANGE[1];
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' copy' : ` copy ${n}`;
    const candidate = `${name.slice(0, max - suffix.length).trimEnd()}${suffix}`;
    if (!layoutNameTaken(doc, candidate)) return candidate;
  }
}

function run(store: AppStoreApi, label: string, op: (d: ProjectDoc) => void): boolean {
  try {
    store.getState().execute(label, op);
    return true;
  } catch (e) {
    reportActionError(store, e);
    return false;
  }
}

/** A new, empty layout after the last one; it becomes the active layout (R-59). Returns its id, or null if refused. */
export function addLayout(store: AppStoreApi): Id | null {
  const doc = store.getState().doc;
  const layout: Layout = {
    id: newId(),
    name: newLayoutName(doc),
    sortOrder: nextSortOrder(doc),
    createdAt: new Date().toISOString(),
  };
  if (!run(store, `New layout "${layout.name}"`, (d) => createLayout(d, layout))) return null;
  store.getState().setActiveLayout(layout.id);
  return layout.id;
}

/** Copies a layout with its placements, KEEPING their lineage ids (R-59, R-60); the copy becomes active. */
export function copyLayout(store: AppStoreApi, sourceId: Id): Id | null {
  const doc = store.getState().doc;
  const source = doc.layouts[sourceId];
  if (!source) return null;
  const target: Layout = {
    id: newId(),
    name: copyLayoutName(doc, source.name),
    sortOrder: nextSortOrder(doc),
    createdAt: new Date().toISOString(),
  };
  const idMap: Record<Id, Id> = {};
  for (const p of Object.values(doc.placements)) if (p.layoutId === sourceId) idMap[p.id] = newId();
  if (!run(store, `Duplicate layout "${source.name}"`, (d) => duplicateLayout(d, sourceId, target, idMap))) return null;
  store.getState().setActiveLayout(target.id);
  return target.id;
}

/** Returns false when the name is refused (empty, too long, or used by another layout); a toast says why. */
export function renameLayoutTo(store: AppStoreApi, id: Id, name: string): boolean {
  const doc = store.getState().doc;
  const previous = doc.layouts[id]?.name;
  if (previous === undefined) return false;
  if (layoutNameTaken(doc, name, id)) {
    store.getState().pushToast({ kind: 'error', text: `A layout named "${name.trim()}" already exists` });
    return false;
  }
  return run(store, `Rename layout "${previous}"`, (d) => renameLayout(d, id, name));
}

/**
 * Deletes a layout and its placements as ONE history step (R-59: not the last one). There is no confirm dialog: a
 * toast offers Undo, and undoing the step brings the layout back with its placements and switches to it (R-05b).
 */
export function removeLayout(store: AppStoreApi, id: Id): boolean {
  const layout = store.getState().doc.layouts[id];
  if (!layout) return false;
  if (!run(store, `Delete layout "${layout.name}"`, (d) => deleteLayout(d, id))) return false;
  const stepCount = store.getState().history.past.length;
  store.getState().pushToast({
    kind: 'info',
    text: `Deleted layout "${layout.name}"`,
    action: {
      label: 'Undo',
      run() {
        const s = store.getState();
        if (s.history.past.length === stepCount) s.undo();
        else s.pushToast({ kind: 'info', text: 'Use Undo in the header to step back further' });
      },
    },
  });
  return true;
}

/** `/p/<project>?compare=a,b`, or the plain workspace when no pair is given. */
export const compareUrl = (projectId: Id, pair: readonly [Id, Id] | null): string =>
  pair ? `/p/${projectId}?compare=${pair[0]},${pair[1]}` : `/p/${projectId}`;

/**
 * Navigation goes through a dynamic import: the router reaches this module through the action registry, and a static
 * import would make the registry build run before this file has finished evaluating.
 */
const goTo = (url: string, opts?: { replace?: boolean }): void => {
  void import('../../router').then((r) => r.navigate(url, opts));
};

/** Starts comparing the active layout with the next one (or `pair`); with fewer than two layouts a toast explains. */
export function startCompare(store: AppStoreApi, pair?: readonly [Id, Id]): void {
  const s = store.getState();
  const layouts = sortedLayouts(s.doc);
  if (layouts.length < 2) {
    s.pushToast({ kind: 'info', text: 'Create a second layout to compare' });
    return;
  }
  let target = pair;
  if (!target) {
    const active = s.view.activeLayoutId;
    const first = active !== null && active in s.doc.layouts ? active : (layouts[0] as Layout).id;
    const other = layouts.find((l) => l.id !== first) as Layout;
    target = [first, other.id];
  }
  s.setSelection({ kind: 'none' });
  s.setCamera2D(null); // each pane is narrower than the plan view: refit
  goTo(compareUrl(s.projectId, [target[0], target[1]]));
}

export function exitCompare(store: AppStoreApi): void {
  store.getState().setCamera2D(null);
  goTo(compareUrl(store.getState().projectId, null));
}

/** Changes the pair shown without adding a history entry. */
export const switchCompare = (projectId: Id, pair: readonly [Id, Id]): void =>
  goTo(compareUrl(projectId, pair), { replace: true });

/** Which layout the rename dialog of the switcher is editing (null = closed). Shared with the keyboard-less actions. */
export const layoutUi = createStore<{ renamingId: Id | null }>()(() => ({ renamingId: null }));

const activeId = ({ store }: ActionContext): Id | null => {
  const s = store.getState();
  return s.view.activeLayoutId !== null && s.view.activeLayoutId in s.doc.layouts ? s.view.activeLayoutId : null;
};

/** Registry entries (A§7.0). The switcher's menu items and these act on the active layout. */
export const layoutActions = {
  newLayout: ({ store }) => void addLayout(store),
  duplicateLayout(ctx) {
    const id = activeId(ctx);
    if (id) copyLayout(ctx.store, id);
  },
  renameLayout(ctx) {
    const id = activeId(ctx);
    if (id) layoutUi.setState({ renamingId: id });
  },
  deleteLayout(ctx) {
    const id = activeId(ctx);
    if (id) removeLayout(ctx.store, id);
  },
  toggleCompare({ store }) {
    if (getCompareLayouts()) exitCompare(store);
    else startCompare(store);
  },
} as const satisfies Record<string, ActionRun>;
