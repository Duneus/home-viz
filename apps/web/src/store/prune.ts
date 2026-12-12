import type { ProjectDoc } from '@hvm/domain';
import type { ToolOverlay } from '../editor/tools/types';
import type { Hit } from '../plan2d/hit';
import type { AppState, Selection } from './store';

type Prunable = Pick<AppState, 'selection' | 'hover' | 'toolOverlay'>;

function pruneSelection(selection: Selection, doc: ProjectDoc): Selection {
  if (selection.kind === 'structure') {
    const wallIds = selection.wallIds.filter((id) => id in doc.walls);
    const openingIds = selection.openingIds.filter((id) => id in doc.openings);
    if (wallIds.length === 0 && openingIds.length === 0) return { kind: 'none' };
    if (wallIds.length === selection.wallIds.length && openingIds.length === selection.openingIds.length) {
      return selection;
    }
    return { kind: 'structure', wallIds, openingIds };
  }
  if (selection.kind === 'items') {
    const placementIds = selection.placementIds.filter((id) => id in doc.placements);
    if (placementIds.length === 0) return { kind: 'none' };
    return placementIds.length === selection.placementIds.length ? selection : { kind: 'items', placementIds };
  }
  return selection;
}

function hitExists(hit: Hit, doc: ProjectDoc): boolean {
  switch (hit.kind) {
    case 'wall-endpoint':
      return hit.ref.wallId in doc.walls;
    case 'wall':
      return hit.wallId in doc.walls;
    case 'opening':
      return hit.openingId in doc.openings;
    case 'item':
    case 'item-rotate':
      return hit.placementId in doc.placements;
    case 'proposal-wall':
      return true;
  }
}

function overlayExists(overlay: ToolOverlay, doc: ProjectDoc): boolean {
  return overlay.kind !== 'opening-preview' || overlay.wallId in doc.walls;
}

/** After a document change (undo, redo, any op): drop selection, hover and overlay references that no longer exist. */
export function pruneSession(s: Prunable, doc: ProjectDoc): Partial<Prunable> {
  const out: Partial<Prunable> = {};
  const selection = pruneSelection(s.selection, doc);
  if (selection !== s.selection) out.selection = selection;
  if (s.hover && !hitExists(s.hover, doc)) out.hover = null;
  if (s.toolOverlay && !overlayExists(s.toolOverlay, doc)) out.toolOverlay = null;
  return out;
}
