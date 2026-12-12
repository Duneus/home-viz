import { DomainError } from '../model/errors';
import { LAYOUT_NAME_LENGTH_RANGE } from '../model/limits';
import type { Id, Layout, Placement, ProjectDoc } from '../model/types';

function validName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < LAYOUT_NAME_LENGTH_RANGE[0] || trimmed.length > LAYOUT_NAME_LENGTH_RANGE[1]) {
    throw new DomainError('INVALID_ARGUMENT', 'layout name must have 1 to 80 characters');
  }
  return trimmed;
}

function validateNewLayout(doc: ProjectDoc, l: Layout): Layout {
  if (l.id in doc.layouts) throw new DomainError('INVALID_ARGUMENT', `layout ${l.id} exists`);
  if (!Number.isFinite(l.sortOrder)) throw new DomainError('INVALID_ARGUMENT', 'sortOrder is not finite');
  return { id: l.id, name: validName(l.name), sortOrder: l.sortOrder, createdAt: l.createdAt };
}

/** A new, empty layout (R-59). The caller picks `sortOrder` (it places the layout in the switcher). */
export function createLayout(doc: ProjectDoc, l: Layout): void {
  doc.layouts[l.id] = validateNewLayout(doc, l);
}

/**
 * Copies every placement of `sourceId` into the new layout `target` and KEEPS their lineageId (R-59, R-60), so a diff of
 * source and copy is all-unchanged. `idMap` maps every source placement id to the id of its copy.
 */
export function duplicateLayout(doc: ProjectDoc, sourceId: Id, target: Layout, idMap: Record<Id, Id>): void {
  if (!(sourceId in doc.layouts)) throw new DomainError('NOT_FOUND', `layout ${sourceId}`);
  const layout = validateNewLayout(doc, target);
  const sources = Object.values(doc.placements).filter((p) => p.layoutId === sourceId);
  const used = new Set<Id>();
  const copies: Placement[] = sources.map((p) => {
    const id = idMap[p.id];
    if (id === undefined) throw new DomainError('INVALID_ARGUMENT', `idMap has no entry for ${p.id}`);
    if (id in doc.placements || used.has(id)) throw new DomainError('INVALID_ARGUMENT', `duplicate id ${id}`);
    used.add(id);
    return { ...p, id, layoutId: layout.id };
  });
  doc.layouts[layout.id] = layout;
  for (const c of copies) doc.placements[c.id] = c;
}

export function renameLayout(doc: ProjectDoc, id: Id, name: string): void {
  const layout = doc.layouts[id];
  if (!layout) throw new DomainError('NOT_FOUND', `layout ${id}`);
  layout.name = validName(name);
}

/** Removes the layout and its placements. Throws `LAST_LAYOUT` if it is the only one (R-59). */
export function deleteLayout(doc: ProjectDoc, id: Id): void {
  if (!(id in doc.layouts)) throw new DomainError('NOT_FOUND', `layout ${id}`);
  if (Object.keys(doc.layouts).length <= 1) throw new DomainError('LAST_LAYOUT', 'a project needs at least one layout');
  for (const p of Object.values(doc.placements)) {
    if (p.layoutId === id) delete doc.placements[p.id];
  }
  delete doc.layouts[id];
}
