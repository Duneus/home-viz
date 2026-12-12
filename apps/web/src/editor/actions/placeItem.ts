import { addPlacements, type Id, type ItemSpec, newPlacementFromSpec, type Vec2 } from '@hvm/domain';
import { getModels } from '../../api/endpoints';
import { reportActionError } from '../../store/errors';
import { selectCmPerPx, selectGeometry } from '../../store/selectors';
import type { AppState, AppStoreApi } from '../../store/store';

/** A new item that lands on an occupied spot is shifted by this much (cm) so copies never hide each other. */
const CASCADE_STEP_CM = 25;
const CASCADE_TRIES = 24;
/** Two centres closer than this (cm) count as "the same spot". */
const SAME_SPOT_CM = 10;

export const newId = (): Id => crypto.randomUUID();

/**
 * Where "Add" puts an item (R-33): the centre of what the user is looking at. In 3D-only mode that is the orbit
 * target on the floor, otherwise the 2D camera centre; before the camera exists, the walls' centre, the plan's
 * centre, or a default room-sized spot.
 */
export function viewCentre(s: AppState): Vec2 {
  const cmPerPx = selectCmPerPx(s) ?? 1;
  const { viewMode, camera3D, camera2D } = s.view;
  if (viewMode === '3d' && camera3D) return { x: camera3D.target[0] * 100, y: camera3D.target[2] * 100 };
  if (camera2D) return { x: camera2D.cx * cmPerPx, y: camera2D.cy * cmPerPx };
  const bounds = selectGeometry(s).bounds;
  if (bounds) return { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 };
  if (s.plan) return { x: (s.plan.widthPx * cmPerPx) / 2, y: (s.plan.heightPx * cmPerPx) / 2 };
  return { x: 500, y: 350 };
}

export interface PlaceOptions {
  /** World cm of the item's centre. Default: `viewCentre`, nudged off any item already standing there. */
  at?: Vec2;
  libraryItemId?: Id | null;
  /** Select the new item (default true). */
  select?: boolean;
}

/** Extends `modelAssets` for a library model that this project does not hold yet (A§7.1, "GET /api/models?ids="). */
function ensureModelAsset(store: AppStoreApi, assetId: Id): void {
  if (store.getState().modelAssets[assetId]) return;
  getModels([assetId])
    .then((assets) => store.getState().addModelAssets(assets))
    .catch(() => {
      // The 3D view and the plan show a plain box until the asset is known; nothing else depends on it.
    });
}

/**
 * Adds one item to the active layout as ONE history step ("Add <name>") and selects it. Returns the new id, or null
 * when nothing was added (no layout, or the op was refused: a toast says why).
 */
export function placeSpec(store: AppStoreApi, spec: ItemSpec, opts: PlaceOptions = {}): Id | null {
  const s = store.getState();
  const layoutId = s.view.activeLayoutId;
  if (layoutId === null) return null;

  const inLayout = Object.values(s.doc.placements).filter((p) => p.layoutId === layoutId);
  let at = opts.at ?? viewCentre(s);
  if (!opts.at) {
    for (let i = 0; i < CASCADE_TRIES; i++) {
      const spot = at;
      if (!inLayout.some((p) => Math.hypot(p.xCm - spot.x, p.yCm - spot.y) < SAME_SPOT_CM)) break;
      at = { x: at.x + CASCADE_STEP_CM, y: at.y + CASCADE_STEP_CM };
    }
  }
  const id = newId();
  const placement = newPlacementFromSpec(spec, {
    id,
    layoutId,
    lineageId: newId(),
    libraryItemId: opts.libraryItemId ?? null,
    xCm: Math.round(at.x * 10) / 10,
    yCm: Math.round(at.y * 10) / 10,
    sortIndex: 1 + Math.max(-1, ...inLayout.map((p) => p.sortIndex)),
  });
  try {
    s.execute(`Add ${spec.name}`, (d) => addPlacements(d, [placement]));
  } catch (e) {
    reportActionError(store, e);
    return null;
  }
  if (opts.select !== false) store.getState().setSelection({ kind: 'items', placementIds: [id] });
  if (spec.modelAssetId) ensureModelAsset(store, spec.modelAssetId);
  return id;
}
