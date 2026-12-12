import {
  computeLayoutWarnings,
  diffLayouts,
  type Id,
  type LayoutDiff,
  type Placement,
  type ProjectDoc,
  type WallGeometry,
} from '@hvm/domain';
import { pathWorldPolygon } from '../draw';
import { layoutPlacements, placementCorners } from '../hit';
import type { Ctx2D, Layer, RenderContext } from '../types';

/** Compare colours (R-60): only in A red, only in B green, moved / rotated / resized amber. */
export const DIFF_COLORS = {
  removed: '#d64040',
  added: '#2a9d5c',
  changed: '#e09a1a',
  warning: '#c0392b',
} as const;

export type DiffSide = 'a' | 'b';
export type DiffKind = 'removed' | 'added' | 'changed';

/** What one pane marks: the placement, how it differs, and for a change the pose it has in the other layout. */
export interface DiffMarker {
  placement: Placement;
  kind: DiffKind;
  other?: Placement;
}

/** The markers of one pane, in draw order. A pane shows A's side of the diff, or B's. */
export function diffMarkers(diff: LayoutDiff, side: DiffSide): DiffMarker[] {
  const markers: DiffMarker[] =
    side === 'a'
      ? diff.onlyA.map((placement) => ({ placement, kind: 'removed' as const }))
      : diff.onlyB.map((placement) => ({ placement, kind: 'added' as const }));
  for (const c of diff.changed) {
    markers.push(
      side === 'a' ? { placement: c.a, kind: 'changed', other: c.b } : { placement: c.b, kind: 'changed', other: c.a },
    );
  }
  return markers;
}

let pair: { a: Id; b: Id } | null = null;

/**
 * Switches the layer on for the two panes of the compare view (`null` = off, so the main plan view never draws diff
 * marks). A pane is told apart by `input.layoutId`; the store keeps ONE document, so both panes see the same
 * placements and the layer works out A and B itself (the `diff` field of the render input stays unused).
 */
export function setCompareLayouts(next: { a: Id; b: Id } | null): void {
  pair = next;
}

/** The layouts the compare view is showing, or null when it is not open. */
export const getCompareLayouts = (): { a: Id; b: Id } | null => pair;

let diffFor: { placements: ProjectDoc['placements']; a: Id; b: Id; diff: LayoutDiff } | null = null;
function currentDiff(doc: ProjectDoc, p: { a: Id; b: Id }): LayoutDiff {
  if (diffFor && diffFor.placements === doc.placements && diffFor.a === p.a && diffFor.b === p.b) return diffFor.diff;
  const all = Object.values(doc.placements);
  const diff = diffLayouts(
    all.filter((q) => q.layoutId === p.a),
    all.filter((q) => q.layoutId === p.b),
  );
  diffFor = { placements: doc.placements, a: p.a, b: p.b, diff };
  return diff;
}

/** Warnings of a compared layout's placements by id (the plan input only carries those of the active layout). */
let warnedFor: { doc: ProjectDoc; layoutId: Id; geometry: WallGeometry; ids: ReadonlySet<Id> } | null = null;
function warnedIds(doc: ProjectDoc, layoutId: Id, geometry: WallGeometry): ReadonlySet<Id> {
  if (warnedFor && warnedFor.doc === doc && warnedFor.layoutId === layoutId && warnedFor.geometry === geometry) {
    return warnedFor.ids;
  }
  const ids = new Set<Id>();
  for (const w of computeLayoutWarnings(doc, layoutId, geometry)) {
    ids.add(w.placementId);
    if (w.kind === 'item-item') ids.add(w.otherId);
  }
  warnedFor = { doc, layoutId, geometry, ids };
  return ids;
}

const outline = (ctx: Ctx2D, rc: RenderContext, p: Placement): void => {
  pathWorldPolygon(ctx, rc, placementCorners(p));
};

function drawMarker(rc: RenderContext, m: DiffMarker): void {
  const { ctx, vp } = rc;
  const color = DIFF_COLORS[m.kind];
  if (m.other) {
    // The ghost: where the other layout has this item, dashed, with a line from there to here when it moved.
    outline(ctx, rc, m.other);
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash([]);
    const from = vp.worldToScreen({ x: m.other.xCm, y: m.other.yCm });
    const to = vp.worldToScreen({ x: m.placement.xCm, y: m.placement.yCm });
    if (Math.hypot(from.x - to.x, from.y - to.y) > 3) {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  outline(ctx, rc, m.placement);
  ctx.fillStyle = `${color}33`;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function drawWarningBadge(rc: RenderContext, p: Placement): void {
  const { ctx, vp } = rc;
  const corners = placementCorners(p).map((c) => vp.worldToScreen(c));
  const top = corners.reduce((a, c) => (c.y < a.y ? c : a));
  ctx.beginPath();
  ctx.arc(top.x, top.y, 8, 0, Math.PI * 2);
  ctx.fillStyle = DIFF_COLORS.warning;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', top.x, top.y + 0.5);
}

/** Compare: only-in-A red, only-in-B green, changed amber with a ghost of the other pose; a badge on colliding items. */
export const diffLayer: Layer = {
  id: 'diff',
  target: 'scene',
  draw(rc) {
    const { input } = rc;
    if (!pair || input.layoutId === null) return;
    const side: DiffSide | null = input.layoutId === pair.a ? 'a' : input.layoutId === pair.b ? 'b' : null;
    if (!side) return;

    const warned = warnedIds(input.doc, input.layoutId, input.geometry);
    for (const p of layoutPlacements(input)) if (warned.has(p.id)) drawWarningBadge(rc, p);
    for (const m of diffMarkers(currentDiff(input.doc, pair), side)) drawMarker(rc, m);
  },
};
