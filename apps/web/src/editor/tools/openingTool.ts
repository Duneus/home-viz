import {
  clearSpanOf,
  distanceToSegment,
  OPENING_DEFAULTS,
  type Opening,
  type OpeningType,
  type ProjectDoc,
  placeOpening,
  slideFitOpening,
  type Vec2,
  type Wall,
} from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import { newId, runStructureOp } from '../actions/structure';
import type { PointerInput, Tool, ToolContext, ToolOverlayOf } from './types';

/** What the placement preview shows beyond the overlay's own fields: the fitted width and the door swing side. */
export interface PreviewExtras {
  widthCm: number;
  swing: Opening['swing'];
}
const extrasOf = new WeakMap<object, PreviewExtras>();
export const previewExtras = (overlay: ToolOverlayOf<'opening-preview'>): PreviewExtras | undefined =>
  extrasOf.get(overlay);

/** The cursor must be this far from the centre-line (cm) before it picks the swing side. */
const SIDE_DEAD_ZONE_CM = 1.5;

/** The wall nearest to `world` within its half thickness plus `tolCm`, or null. */
export function wallAt(doc: ProjectDoc, world: Vec2, tolCm: number): Wall | null {
  let best: { wall: Wall; d: number } | null = null;
  for (const wall of Object.values(doc.walls)) {
    const d = distanceToSegment({ p: wall.a, q: wall.b }, world) - wall.thicknessCm / 2;
    if (d <= tolCm && (!best || d < best.d)) best = { wall, d };
  }
  return best?.wall ?? null;
}

/** Distance along the wall from `a`, and the signed distance to its left (the `(d.y, -d.x)` side), of a point. */
function wallCoordinates(wall: Wall, p: Vec2): { s: number; across: number } {
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const length = Math.hypot(dx, dy) || 1;
  const rx = p.x - wall.a.x;
  const ry = p.y - wall.a.y;
  return { s: (rx * dx + ry * dy) / length, across: (rx * dy - ry * dx) / length };
}

/**
 * The opening a click at `s` would create on `wall`: the default size of `type`, slid along the wall into the free span
 * nearest `s` and shrunk only when that span is narrower (the same fit as `placeOpening`, R-24). Null when no span on
 * the wall can hold at least 30 cm.
 */
export function planOpening(
  doc: ProjectDoc,
  wall: Wall,
  type: OpeningType,
  s: number,
  swing: Opening['swing'] = 'left',
  id = 'preview',
): Opening | null {
  const defaults = OPENING_DEFAULTS[type];
  const wanted: Opening = {
    id,
    wallId: wall.id,
    type,
    status: 'confirmed',
    offsetCm: s,
    widthCm: defaults.widthCm,
    heightCm: defaults.heightCm,
    sillCm: defaults.sillCm,
    hinge: 'start',
    swing,
    guessedType: null,
  };
  const others = Object.values(doc.openings).filter((o) => o.wallId === wall.id);
  const fit = slideFitOpening(wanted, clearSpanOf(doc.walls, wall.id), others);
  return fit ? { ...wanted, ...fit } : null;
}

interface Hover {
  wall: Wall;
  opening: Opening | null;
}

function hoverAt(store: AppStoreApi, type: OpeningType, i: PointerInput): Hover | null {
  const doc = store.getState().doc;
  const wall = wallAt(doc, i.world, 6 * i.cmPerScreenPx);
  if (!wall) return null;
  const { s, across } = wallCoordinates(wall, i.world);
  const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  const swing = across < -SIDE_DEAD_ZONE_CM ? 'right' : 'left';
  return { wall, opening: planOpening(doc, wall, type, Math.min(length, Math.max(0, s)), swing) };
}

/**
 * The door and window tools (R-24). Hovering a wall previews the opening exactly as it will be placed; a click places
 * it with `placeOpening` (slide, then shrink). The door tool places a passage while Shift is held. A door opens toward
 * the side of the wall the pointer is on.
 */
export function createOpeningTool(id: 'door' | 'window'): Tool {
  const typeOf = (i: Pick<PointerInput, 'shift'>): OpeningType =>
    id === 'window' ? 'window' : i.shift ? 'passage' : 'door';

  const show = (c: ToolContext, i: PointerInput): Hover | null => {
    const hover = hoverAt(c.store, typeOf(i), i);
    if (!hover?.opening) {
      c.store.getState().setOverlay(null);
      return hover;
    }
    const overlay: ToolOverlayOf<'opening-preview'> = {
      kind: 'opening-preview',
      wallId: hover.wall.id,
      offsetCm: hover.opening.offsetCm,
      type: hover.opening.type,
    };
    extrasOf.set(overlay, { widthCm: hover.opening.widthCm, swing: hover.opening.swing });
    c.store.getState().setOverlay(overlay);
    return hover;
  };

  return {
    id,
    cursor: () => 'crosshair',
    hint: () =>
      id === 'window' ? 'Click a wall to place a window.' : 'Click a wall to place a door. Shift: a passage (no leaf).',

    onHover: (i, c) => void show(c, i),
    onPointerMove: (i, c) => void show(c, i),

    onPointerDown(i, c) {
      if (i.button !== 0) return;
      const hover = hoverAt(c.store, typeOf(i), i);
      if (!hover) return;
      if (!hover.opening) {
        c.store.getState().pushToast({ kind: 'info', text: `There is no room for a ${typeOf(i)} on this wall.` });
        return;
      }
      const opening: Opening = { ...hover.opening, id: newId() };
      const placed = runStructureOp(c.store, `Add ${opening.type}`, (d) => placeOpening(d, opening));
      if (!placed) return;
      c.store.getState().setSelection({ kind: 'structure', wallIds: [], openingIds: [opening.id] });
      c.store.getState().setOverlay(null);
    },

    deactivate(c) {
      c.store.getState().setOverlay(null);
    },
  };
}
