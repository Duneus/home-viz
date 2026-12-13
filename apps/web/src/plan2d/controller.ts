import type { Camera2D, Id, Vec2 } from '@hvm/domain';
import { setToolContextProvider } from '../editor/keyboard/toolContext';
import { panTool } from '../editor/tools/pan';
import { TOOLS } from '../editor/tools/registry';
import type { PointerInput, Tool, ToolContext } from '../editor/tools/types';
import { globalStore } from '../store/globalStore';
import type { AppState, AppStoreApi } from '../store/store';
import { modelCache } from '../view3d/models/cache';
import { setCursorWorld } from './cursorStore';
import { HIT_TOLERANCE_PX, hitTest, layoutPlacements } from './hit';
import { selectPlanInput } from './planInput';
import { PlanRenderer } from './renderer';
import type { PlanRenderInput } from './types';
import { classifyWheel, Viewport, type WorldBounds, wheelZoomFactor } from './viewport';

/** Air around the content when fitting the view, in CSS px. */
export const FIT_MARGIN_PX = 32;
/** What an empty project without plan shows when fitted: roughly a 10 x 7 m room. */
const EMPTY_BOUNDS: WorldBounds = { min: { x: 0, y: 0 }, max: { x: 1000, y: 700 } };

export interface TextRequest {
  anchor: Vec2;
  initial: string;
  onCommit(v: string): void;
}

export interface PlanElements {
  /** The element whose size the view follows (the stacked canvases fill it). */
  root: HTMLElement;
  raster: HTMLCanvasElement;
  scene: HTMLCanvasElement;
}

/** The world rectangle `fit` should show: the plan raster, the walls and the items of the shown layout. */
export function contentBounds(s: AppState, input: PlanRenderInput): WorldBounds {
  const cm = input.cmPerPx ?? 1;
  const boxes: WorldBounds[] = [];
  if (s.plan) boxes.push({ min: { x: 0, y: 0 }, max: { x: s.plan.widthPx * cm, y: s.plan.heightPx * cm } });
  if (input.geometry.bounds) boxes.push(input.geometry.bounds);
  for (const p of layoutPlacements(input)) {
    const r = Math.hypot(p.widthCm, p.depthCm) / 2;
    boxes.push({ min: { x: p.xCm - r, y: p.yCm - r }, max: { x: p.xCm + r, y: p.yCm + r } });
  }
  if (boxes.length === 0) return EMPTY_BOUNDS;
  return boxes.reduce((a, b) => ({
    min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y) },
    max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y) },
  }));
}

const shallowEqual = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
};

/**
 * Everything imperative about one plan view: the two canvases, the camera, painting on the next animation frame and
 * pointer/wheel input (A§7.6). No React re-render happens on pointer move; React only hosts the overlays.
 */
export class PlanController {
  readonly renderer = new PlanRenderer(new Viewport({ cx: 0, cy: 0, zoom: 1 }, 1, 1, 1));
  onTextRequest: ((req: TextRequest) => void) | null = null;

  private width = 0;
  private height = 0;
  private dpr = 1;
  private frame = 0;
  private rasterDirty = true;
  private pendingCursor: Vec2 | null | undefined;
  private lastRasterKey: unknown[] = [];
  /** The tool that received the pointer-down, so that a tool switch mid-drag cannot split a gesture. */
  private activeTool: Tool | null = null;
  private offs: (() => void)[] = [];

  readonly toolContext: ToolContext;

  constructor(
    private readonly store: AppStoreApi,
    private readonly els: PlanElements,
    private readonly layoutId?: Id | null,
    private readonly isMain = true,
  ) {
    this.toolContext = {
      store,
      hitTest: (world, tolPx = HIT_TOLERANCE_PX) => {
        const k = this.viewport().cmPerScreenPx();
        return hitTest(world, tolPx * k, selectPlanInput(store.getState(), this.layoutId), k);
      },
      requestText: (req) => this.onTextRequest?.(req),
    };
  }

  start(): void {
    const { root, scene } = this.els;
    const resize = new ResizeObserver(() => this.resize());
    resize.observe(root);
    this.offs.push(() => resize.disconnect());
    this.resize();

    this.offs.push(
      this.store.subscribe(
        (s) => ({
          input: selectPlanInput(s, this.layoutId),
          cam: s.view.camera2D,
          tool: s.tool,
          space: s.modifiers.space,
        }),
        () => this.schedule(),
        { equalityFn: shallowEqual },
      ),
      globalStore.subscribe((s, prev) => {
        if (s.settings.grid !== prev.settings.grid) this.schedule();
      }),
      modelCache.subscribe((s, prev) => {
        if (s.states !== prev.states) this.schedule();
      }),
    );
    if (this.isMain) this.offs.push(setToolContextProvider(() => this.toolContext));

    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      o?: AddEventListenerOptions,
    ) => {
      scene.addEventListener(type, fn, o);
      this.offs.push(() => scene.removeEventListener(type, fn));
    };
    on('pointerdown', (e) => this.pointerDown(e));
    on('pointermove', (e) => this.pointerMove(e));
    on('pointerup', (e) => this.pointerUp(e));
    on('pointercancel', (e) => this.pointerUp(e));
    on('pointerleave', () => this.pointerLeave());
    on('dblclick', (e) => this.doubleClick(e));
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => this.wheel(e), { passive: false });
    this.schedule();
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const off of this.offs.splice(0)) off();
    if (this.isMain) setCursorWorld(null);
  }

  /** The viewport for the camera in the store, or a fitted one while the camera is still null. */
  viewport(): Viewport {
    this.syncSize();
    const s = this.store.getState();
    const cmPerPx = selectPlanInput(s, this.layoutId).cmPerPx ?? 1;
    const cam = s.view.camera2D;
    if (cam) return new Viewport(cam, this.width, this.height, cmPerPx);
    const blank = new Viewport({ cx: 0, cy: 0, zoom: 1 }, this.width, this.height, cmPerPx);
    return new Viewport(
      blank.fit(contentBounds(s, selectPlanInput(s, this.layoutId)), FIT_MARGIN_PX),
      this.width,
      this.height,
      cmPerPx,
    );
  }

  /** Zoom about the centre of the view (the zoom buttons). */
  zoomBy(factor: number): void {
    const vp = this.viewport();
    this.store.getState().setCamera2D(vp.zoomAt({ x: this.width / 2, y: this.height / 2 }, factor));
  }

  fit(): void {
    this.store.getState().setCamera2D(null);
  }

  setCamera(cam: Camera2D): void {
    this.store.getState().setCamera2D(cam);
  }

  clientOf(world: Vec2): { x: number; y: number } {
    const p = this.viewport().worldToScreen(world);
    const rect = this.els.scene.getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  /* ---- size and painting ---- */

  /**
   * ResizeObserver callbacks arrive after layout, and under load a pointer event or a coordinate lookup can run
   * in between: the element has moved or grown but `width`/`height` still hold the old size, so the same screen
   * point maps to a different world point than the one the user sees (the camera is centred on the view). Every
   * conversion therefore re-reads the element's size first; `resize()` only does work when it changed.
   */
  private syncSize(): void {
    const rect = this.els.root.getBoundingClientRect();
    if (Math.max(1, Math.round(rect.width)) !== this.width || Math.max(1, Math.round(rect.height)) !== this.height) {
      this.resize();
    }
  }

  private resize(): void {
    const rect = this.els.root.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    this.dpr = window.devicePixelRatio || 1;
    for (const c of [this.els.raster, this.els.scene]) {
      c.width = Math.round(this.width * this.dpr);
      c.height = Math.round(this.height * this.dpr);
    }
    this.rasterDirty = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.frame === 0) this.frame = requestAnimationFrame(() => this.paintFrame());
  }

  private paintFrame(): void {
    this.frame = 0;
    if (this.pendingCursor !== undefined) {
      if (this.isMain) setCursorWorld(this.pendingCursor);
      this.pendingCursor = undefined;
    }
    const s = this.store.getState();
    const input = selectPlanInput(s, this.layoutId);
    if (!s.view.camera2D) {
      // A null camera means "fit" (on open, and after F): store the fitted camera; the change repaints.
      this.store.getState().setCamera2D(this.viewport().cam);
      return;
    }
    const vp = this.viewport();
    this.renderer.setViewport(vp);
    const raster = this.els.raster.getContext('2d');
    const scene = this.els.scene.getContext('2d');
    if (!raster || !scene) return;
    const surfaces = { raster, scene };

    const rasterKey = [
      vp.cam,
      vp.cmPerPx,
      this.width,
      this.height,
      input.raster,
      input.planOpacity,
      input.planHidden,
      input.gridCm,
      input.rasterPlaceholder,
    ];
    if (this.rasterDirty || rasterKey.some((v, i) => !Object.is(v, this.lastRasterKey[i]))) {
      this.lastRasterKey = rasterKey;
      this.rasterDirty = false;
      this.renderer.paint(input, 'raster', surfaces, this.dpr);
    }
    this.renderer.paint(input, 'scene', surfaces, this.dpr);
    this.els.scene.style.cursor = this.cursorFor(s);
  }

  private cursorFor(s: AppState): string {
    if (this.activeTool === panTool || s.modifiers.space) return this.activeTool === panTool ? 'grabbing' : 'grab';
    return TOOLS[s.tool].cursor(s);
  }

  /* ---- input ---- */

  private inputOf(e: PointerEvent | MouseEvent, view: Viewport): PointerInput {
    const rect = this.els.scene.getBoundingClientRect();
    const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    return {
      world: view.screenToWorld(screen),
      screen,
      button: Math.min(2, Math.max(0, e.button)) as 0 | 1 | 2,
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.metaKey || e.ctrlKey,
      cmPerScreenPx: view.cmPerScreenPx(),
      view: '2d',
    };
  }

  private toolFor(e: PointerEvent): Tool {
    const s = this.store.getState();
    return e.button === 1 || s.modifiers.space || s.tool === 'pan' ? panTool : TOOLS[s.tool];
  }

  private pointerDown(e: PointerEvent): void {
    if (e.button === 1) e.preventDefault(); // no autoscroll
    if (this.activeTool || !this.store.getState().view.camera2D) return;
    this.els.scene.setPointerCapture?.(e.pointerId);
    this.activeTool = this.toolFor(e);
    this.activeTool.onPointerDown?.(this.inputOf(e, this.viewport()), this.toolContext);
    this.schedule();
  }

  private pointerMove(e: PointerEvent): void {
    if (!this.store.getState().view.camera2D) return;
    const vp = this.viewport();
    const input = this.inputOf(e, vp);
    this.pendingCursor = input.world;
    this.schedule();
    if (this.activeTool) this.activeTool.onPointerMove?.(input, this.toolContext);
    else this.toolFor(e).onHover?.(input, this.toolContext);
  }

  private pointerUp(e: PointerEvent): void {
    const tool = this.activeTool;
    if (!tool) return;
    this.activeTool = null;
    if (this.els.scene.hasPointerCapture?.(e.pointerId)) this.els.scene.releasePointerCapture(e.pointerId);
    tool.onPointerUp?.(this.inputOf(e, this.viewport()), this.toolContext);
    this.schedule();
  }

  private pointerLeave(): void {
    this.pendingCursor = null;
    this.schedule();
    if (!this.activeTool) this.store.getState().setHover(null);
  }

  private doubleClick(e: MouseEvent): void {
    TOOLS[this.store.getState().tool].onDoubleClick?.(this.inputOf(e, this.viewport()), this.toolContext);
  }

  /** R-28: pinch (ctrl+wheel) and the mouse wheel zoom around the cursor, two-finger scroll pans. */
  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (!this.store.getState().view.camera2D) return;
    const vp = this.viewport();
    if (classifyWheel(e) === 'zoom') {
      const rect = this.els.scene.getBoundingClientRect();
      this.setCamera(vp.zoomAt({ x: e.clientX - rect.left, y: e.clientY - rect.top }, wheelZoomFactor(e)));
    } else {
      this.setCamera(vp.panBy(-e.deltaX, -e.deltaY));
    }
  }
}
