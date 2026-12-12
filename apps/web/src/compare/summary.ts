import { diffLayouts, type Id, type LayoutDiff, type Placement, type ProjectDoc, type Warning } from '@hvm/domain';
import type { DiffKind } from '../plan2d/layers/diff';

export interface PaneSummary {
  name: string;
  items: number;
  /** Number of warnings of the full pass (WP-07); null when the pass failed. */
  warnings: number | null;
}

export interface CompareSummary {
  a: PaneSummary;
  b: PaneSummary;
  diff: LayoutDiff;
}

const placementsOf = (doc: ProjectDoc, layoutId: Id): Placement[] =>
  Object.values(doc.placements).filter((p) => p.layoutId === layoutId);

/** Item counts, warning counts (`warningsOf` is the full pass of one layout) and the diff of layouts A and B. */
export function summarize(
  doc: ProjectDoc,
  a: Id,
  b: Id,
  warningsOf: (layoutId: Id) => readonly Warning[],
): CompareSummary {
  const pane = (id: Id): PaneSummary => {
    let warnings: number | null = null;
    try {
      warnings = warningsOf(id).length;
    } catch (e) {
      console.error('computing layout warnings failed', e);
    }
    return { name: doc.layouts[id]?.name ?? '', items: placementsOf(doc, id).length, warnings };
  };
  return { a: pane(a), b: pane(b), diff: diffLayouts(placementsOf(doc, a), placementsOf(doc, b)) };
}

export interface ChangeLine {
  key: string;
  kind: DiffKind;
  name: string;
  text: string;
}

const round = (n: number): string => String(Math.round(n * 10) / 10);

/** One line per difference, for the list under the panes: "Sofa only in A", "Table moved 40 cm and rotated 90°". */
export function changeLines(diff: LayoutDiff): ChangeLine[] {
  const lines: ChangeLine[] = [];
  for (const p of diff.onlyA) lines.push({ key: p.id, kind: 'removed', name: p.name, text: 'only in A' });
  for (const p of diff.onlyB) lines.push({ key: p.id, kind: 'added', name: p.name, text: 'only in B' });
  for (const c of diff.changed) {
    const parts: string[] = [];
    if (c.moved) parts.push(`moved ${round(Math.hypot(c.a.xCm - c.b.xCm, c.a.yCm - c.b.yCm))} cm`);
    if (c.rotated) {
      const turn = Math.abs(c.a.rotationDeg - c.b.rotationDeg) % 360;
      parts.push(`rotated ${round(turn > 180 ? 360 - turn : turn)}°`);
    }
    if (c.resized) parts.push('resized');
    lines.push({ key: `${c.a.id}:${c.b.id}`, kind: 'changed', name: c.b.name, text: parts.join(', ') });
  }
  return lines;
}
