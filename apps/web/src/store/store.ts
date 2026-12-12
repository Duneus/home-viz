import type { DetectionResult, WorkToWorld } from '@hvm/detection';
import type {
  Calibration,
  Camera2D,
  Camera3D,
  DetectionParams,
  Id,
  ProjectDoc,
  StageName,
  ViewState,
  WallGeometry,
} from '@hvm/domain';
import type { ModelAssetDto, PlanFileDto } from '@hvm/shared';
import { freeze } from 'immer';
import { createContext, createElement, type ReactNode, useContext } from 'react';
import { useStore } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { ToolOverlay } from '../editor/tools/types';
import type { Hit } from '../plan2d/hit';
import { createDocActions } from './docSlice';
import type { Gesture, GestureInit, GestureMeta } from './gesture';
import { EMPTY_HISTORY, type HistoryStep } from './history';
import { createSessionActions } from './sessionSlice';
import { createViewActions } from './viewSlice';

/* ---- Types of the store (A§7.1). Implementations: WP-10a. ---- */

export type Selection =
  | { kind: 'none' }
  | { kind: 'structure'; wallIds: Id[]; openingIds: Id[] } // Plan setup only
  | { kind: 'items'; placementIds: Id[] }; // Furnish only

export type ToolId =
  | 'select'
  | 'pan'
  | 'calibrate'
  | 'wall'
  | 'door'
  | 'window'
  | 'measure'
  | 'detect-region'
  | 'eyedropper';

export interface SaveState {
  status: 'saved' | 'saving' | 'retrying' | 'error';
  lastError: string | null;
  dirty: boolean;
  lastSavedAt: number | null;
  fatal: 'not-found' | null;
}

export interface RasterHandle {
  widthPx: number;
  heightPx: number;
  full:
    | { kind: 'single'; bitmap: ImageBitmap } // default
    | { kind: 'tiles'; tileSize: number; tiles: { col: number; row: number; bitmap: ImageBitmap }[] }; // only if S1 requires
  overview: { bitmap: ImageBitmap; scale: number }; // scale = overview px per raster px
  texture: { bitmap: ImageBitmap; scale: number }; // 3D floor texture (<= min(4096, GPU max))
}

export interface DetectionProposal {
  runId: Id | null;
  params: DetectionParams;
  result: Omit<DetectionResult, 'mask'>;
  maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null;
  geometry: WallGeometry; // computed once on arrival
  calibrationAtRun: Calibration; // the proposal is cleared if doc.calibration changes
  shownAnyway: boolean; // failed outcome displayed on request
}
export interface DetectionUiState {
  dialogOpen: boolean;
  status: 'idle' | 'running' | 'done';
  progress: { stage: StageName; fraction: number } | null;
  draftParams: DetectionParams;
  showMask: boolean;
  reviewIndex: number | null; // low-confidence stepper
}

export interface Toast {
  id: string;
  kind: 'info' | 'warning' | 'error';
  text: string;
  action?: { label: string; run(): void };
  ttlMs: number; // 6 s default (§5.5)
}

export interface AppState {
  // ---- document (undoable) ----
  projectId: Id;
  doc: ProjectDoc; // committed; immutable (immer-frozen)
  docVersion: number; // +1 on every commit/undo/redo
  history: { past: HistoryStep[]; future: HistoryStep[] };
  gesture: Gesture | null; // transient shared state (R-05e)

  // ---- files & derived handles (not undoable) ----
  plan: PlanFileDto | null;
  raster: RasterHandle | null; // decoded bitmaps; null while loading / missing
  rasterStatus: 'none' | 'loading' | 'ready' | 'missing';
  /** From ProjectBundle.modelAssets; extended when a library model is placed (GET /api/models?ids=...). */
  modelAssets: Record<Id, ModelAssetDto>;

  // ---- session (not persisted) ----
  selection: Selection;
  tool: ToolId;
  toolOverlay: ToolOverlay | null; // rubber bands, chain previews, marquee, measure
  hover: Hit | null;
  proposal: DetectionProposal | null; // R-17 proposal layer
  detectionUi: DetectionUiState; // dialog/run status/progress
  toasts: Toast[];
  save: SaveState;
  modifiers: { alt: boolean; shift: boolean; space: boolean };

  // ---- view state (persisted, outside history) ----
  view: ViewState;
}

export interface ExecuteOptions {
  /** Steps with the same key within 1 s merge (arrow nudges, R-05d). */
  mergeKey?: string;
  /** Validate the result with `ProjectDocSchema` even in a production build (the `mutateDoc` test hook). */
  validate?: boolean;
}

export interface DocActions {
  /** Run a domain op as ONE history step. Returns the op's report. */
  execute<R>(label: string, op: (d: ProjectDoc) => R, opts?: ExecuteOptions): R;
  undo(): void;
  redo(): void;
  beginGesture(g: GestureInit): void;
  updateGesture(op: (d: ProjectDoc) => void, meta?: Partial<GestureMeta>): void;
  commitGesture(): void; // executes the latest op through history (one step)
  cancelGesture(): void; // Esc: discard, no step
}

export interface SessionActions {
  setTool(tool: ToolId): void;
  setSelection(selection: Selection): void;
  setHover(hit: Hit | null): void;
  setOverlay(overlay: ToolOverlay | null): void;
  setProposal(proposal: DetectionProposal | null): void;
  setDetectionUi(patch: Partial<DetectionUiState>): void;
  setModifiers(patch: Partial<AppState['modifiers']>): void;
  pushToast(toast: Omit<Toast, 'id' | 'ttlMs'> & { ttlMs?: number }): string; // returns the id
  dismissToast(id: string): void;
  setPlan(plan: PlanFileDto | null): void;
  setRaster(raster: RasterHandle | null, status: AppState['rasterStatus']): void;
  addModelAssets(assets: readonly ModelAssetDto[]): void;
  setSaveState(patch: Partial<SaveState>): void;
}

/** Persisted (debounced PUT /view-state, A§7.4); never in history. */
export interface ViewActions {
  setStep(step: ViewState['step']): void;
  setViewMode(mode: ViewState['viewMode']): void;
  setActiveLayout(layoutId: Id | null): void;
  setCamera2D(camera: Camera2D | null): void;
  setCamera3D(camera: Camera3D | null): void;
  setPlanHidden(hidden: boolean): void;
}

export type AppStore = AppState & DocActions & SessionActions & ViewActions;
/**
 * Vanilla zustand store with the `subscribeWithSelector` middleware applied: renderers and the r3f scene call
 * `store.subscribe(selector, cb, { equalityFn })` outside React. (Spelled out instead of `Mutate<...>`, which only
 * resolves while zustand's middleware typings are in the program.)
 */
export interface AppStoreApi extends StoreApi<AppStore> {
  subscribe: StoreApi<AppStore>['subscribe'] &
    (<U>(
      selector: (state: AppStore) => U,
      listener: (selectedState: U, previousSelectedState: U) => void,
      options?: { equalityFn?: (a: U, b: U) => boolean; fireImmediately?: boolean },
    ) => () => void);
}

export interface CreateAppStoreArgs {
  projectId: Id;
  doc: ProjectDoc;
  view: ViewState;
  plan: PlanFileDto | null;
  modelAssets: readonly ModelAssetDto[];
}

function defaultDetectionUi(plan: PlanFileDto | null): DetectionUiState {
  return {
    dialogOpen: false,
    status: 'idle',
    progress: null,
    draftParams: {
      roiPx: { x: 0, y: 0, width: plan?.widthPx ?? 0, height: plan?.heightPx ?? 0 },
      colorSamples: [],
      sensitivity: 0,
      minThicknessCm: 5,
      maxThicknessCm: 50,
      style: 'auto',
    },
    showMask: false,
    reviewIndex: null,
  };
}

/** One store per opened project (A§7.1). The document is frozen deeply; history starts empty. */
export function createAppStore(args: CreateAppStoreArgs): AppStoreApi {
  const doc = freeze(args.doc, true);
  const firstLayout = Object.values(doc.layouts).sort((a, b) => a.sortOrder - b.sortOrder)[0];
  const active = args.view.activeLayoutId;
  const view: ViewState = {
    ...args.view,
    activeLayoutId: active !== null && active in doc.layouts ? active : (firstLayout?.id ?? null),
  };
  const store = createStore<AppStore>()(
    subscribeWithSelector((setState, getState) => {
      const access = { getState, setState };
      return {
        projectId: args.projectId,
        doc,
        docVersion: 0,
        history: EMPTY_HISTORY,
        gesture: null,
        plan: args.plan,
        raster: null,
        rasterStatus: args.plan ? 'loading' : 'none',
        modelAssets: Object.fromEntries(args.modelAssets.map((a) => [a.id, a])),
        selection: { kind: 'none' },
        tool: 'select',
        toolOverlay: null,
        hover: null,
        proposal: null,
        detectionUi: defaultDetectionUi(args.plan),
        toasts: [],
        save: { status: 'saved', lastError: null, dirty: false, lastSavedAt: null, fatal: null },
        modifiers: { alt: false, shift: false, space: false },
        view,
        ...createDocActions(access),
        ...createSessionActions(access),
        ...createViewActions(access),
      };
    }),
  );
  return store as AppStoreApi;
}

/* ---- React bindings ---- */
const StoreContext = createContext<AppStoreApi | null>(null);

export function AppStoreProvider({ store, children }: { store: AppStoreApi; children: ReactNode }): ReactNode {
  return createElement(StoreContext.Provider, { value: store }, children);
}

export function useAppStoreApi(): AppStoreApi {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useAppStoreApi must be used inside <AppStoreProvider>');
  return store;
}

/** Selector hook. Select primitives or stable references: a selector returning a fresh object re-renders forever. */
export function useAppStore<T>(selector: (s: AppStore) => T): T {
  return useStore(useAppStoreApi(), selector);
}
