import type { Id, Warning } from '@hvm/domain';
import { globalStore } from '../store/globalStore';
import {
  selectActivePlacements,
  selectCmPerPx,
  selectGeometry,
  selectRenderDoc,
  selectWarnings,
} from '../store/selectors';
import type { AppState } from '../store/store';
import { modelCache } from '../view3d/models/cache';
import type { PlanRenderInput } from './types';

/** The visible snap grid (R-44): 5 cm. */
export const GRID_CM = 5;

const NO_WARNINGS: ReadonlyMap<Id, Warning[]> = new Map();
const NO_NAMES: ReadonlyMap<Id, string> = new Map();

let warnedAboutWarnings = false;
/** Warnings of the layout shown; empty without items, and a failing warning pass must not blank the plan. */
function warningsOf(s: AppState, layoutId: Id | null): ReadonlyMap<Id, Warning[]> {
  if (layoutId === null || layoutId !== s.view.activeLayoutId || selectActivePlacements(s).length === 0) {
    return NO_WARNINGS;
  }
  try {
    return selectWarnings(s);
  } catch (e) {
    if (!warnedAboutWarnings) {
      warnedAboutWarnings = true;
      console.error('computing layout warnings failed', e);
    }
    return NO_WARNINGS;
  }
}

let namesFor: AppState['modelAssets'] | null = null;
let names: ReadonlyMap<Id, string> = NO_NAMES;
function modelNamesOf(assets: AppState['modelAssets']): ReadonlyMap<Id, string> {
  if (assets !== namesFor) {
    namesFor = assets;
    names = new Map(Object.values(assets).map((a) => [a.id, a.originalName]));
  }
  return names;
}

let missingFor: unknown = null;
let missing: ReadonlySet<Id> = new Set();
/** Assets the model cache has marked missing; recomputed only when the cache's state record changes. */
function missingModelsOf(states: ReturnType<typeof modelCache.getState>['states']): ReadonlySet<Id> {
  if (states !== missingFor) {
    missingFor = states;
    missing = new Set(
      Object.entries(states)
        .filter(([, st]) => st.status === 'missing')
        .map(([id]) => id),
    );
  }
  return missing;
}

let placeholderFor: AppState['plan'] = null;
let placeholder: { widthPx: number; heightPx: number } | null = null;
function placeholderOf(s: AppState): { widthPx: number; heightPx: number } | null {
  if (s.rasterStatus !== 'missing' || !s.plan) return null;
  if (placeholderFor !== s.plan) {
    placeholderFor = s.plan;
    placeholder = { widthPx: s.plan.widthPx, heightPx: s.plan.heightPx };
  }
  return placeholder;
}

let last: { s: AppState; layoutId: Id | null | undefined; settings: unknown; input: PlanRenderInput } | null = null;

/**
 * Everything the plan renderer paints, derived from the store (A§7.6). Memoized on the state object, so the several
 * callers of one animation frame (paint, hit tests, tools) share one input. `layoutId` overrides the active layout
 * (compare panes, WP-42).
 */
export function selectPlanInput(s: AppState, layoutId?: Id | null): PlanRenderInput {
  const settings = globalStore.getState().settings;
  const missingModels = missingModelsOf(modelCache.getState().states);
  if (
    last &&
    last.s === s &&
    last.layoutId === layoutId &&
    last.settings === settings &&
    last.input.missingModels === missingModels
  ) {
    return last.input;
  }
  const doc = selectRenderDoc(s);
  const shownLayout = layoutId === undefined ? s.view.activeLayoutId : layoutId;
  const setup = s.view.step === 'setup';
  const input: PlanRenderInput = {
    doc,
    geometry: selectGeometry(s),
    layoutId: shownLayout,
    step: s.view.step,
    selection: s.selection,
    hover: s.hover,
    warnings: warningsOf(s, shownLayout),
    overlay: s.toolOverlay,
    gestureMeta: s.gesture?.meta ?? null,
    measuring: s.tool === 'measure',
    proposal: s.proposal,
    showMask: s.detectionUi.showMask,
    raster: s.raster,
    planOpacity: setup ? doc.settings.planOpacitySetup : doc.settings.planOpacityFurnish,
    planHidden: s.view.planHidden,
    cmPerPx: selectCmPerPx(s),
    modelNames: modelNamesOf(s.modelAssets),
    missingModels,
    decor: null,
    diff: null,
    rasterPlaceholder: placeholderOf(s),
    gridCm: settings.grid ? GRID_CM : null,
  };
  last = { s, layoutId, settings, input };
  return input;
}
