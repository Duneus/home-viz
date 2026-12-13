import { type Calibration, createDefaultDoc, type Id, type Vec2 } from '@hvm/domain';
import type { PlanFileDto } from '@hvm/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  calibratePhase,
  calibrateTool,
  constrainAngle,
  drawCalibrateOverlay,
  resetCalibrateTool,
} from '../../src/editor/tools/calibrate';
import {
  applyCalibration,
  calibrationUi,
  closeCalibrationDialogs,
  previewRecalibration,
  submitLength,
} from '../../src/editor/tools/calibrateFlow';
import {
  formatDistance,
  MEASURE_SNAP_MAX_CM,
  measureSnapToleranceCm,
  measureTool,
} from '../../src/editor/tools/measure';
import type { PointerInput, ToolContext } from '../../src/editor/tools/types';
import { setCursorWorld } from '../../src/plan2d/cursorStore';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { Ctx2D, RenderContext } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import { type AppStoreApi, createAppStore, type RasterHandle } from '../../src/store/store';
import { wall } from '../support/stubOps';

const PLAN: PlanFileDto = {
  id: 'plan-1',
  originalName: 'plan.png',
  mime: 'image/png',
  sizeBytes: 1,
  originalUrl: '/o',
  rasterUrl: '/r',
  widthPx: 2000,
  heightPx: 1500,
  originalWidthPx: 2000,
  originalHeightPx: 1500,
  pdfPageCount: null,
  downscaled: false,
};

/** An image project: uncalibrated unless `calibration` is given; one 300 cm wall when `content`. */
function makeProject(opts: { calibration?: Calibration; content?: boolean } = {}): AppStoreApi {
  const doc = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });
  doc.calibration = opts.calibration ?? null;
  if (opts.content) doc.walls.w1 = wall('w1', 0, 0, 300, 0);
  return createAppStore({
    projectId: 'proj',
    doc,
    view: {
      step: 'setup',
      viewMode: '2d',
      activeLayoutId: 'layout-1',
      camera2D: null,
      camera3D: null,
      planHidden: false,
    },
    plan: PLAN,
    modelAssets: [],
  });
}

const ctxOf = (store: AppStoreApi): ToolContext => ({ store, hitTest: () => null, requestText: () => {} });
/** world = screen (1 cm per CSS px). */
const ptr = (x: number, y: number, o: Partial<PointerInput> = {}): PointerInput => ({
  world: { x, y },
  screen: { x, y },
  button: 0,
  shift: false,
  alt: false,
  mod: false,
  cmPerScreenPx: 1,
  view: '2d',
  ...o,
});
const click = (tool: typeof calibrateTool, store: AppStoreApi, x: number, y: number, o: Partial<PointerInput> = {}) => {
  tool.onPointerDown?.(ptr(x, y, o), ctxOf(store));
  tool.onPointerUp?.(ptr(x, y, o), ctxOf(store));
};
const idLength = (store: AppStoreApi): Id[] => Object.keys(store.getState().doc.walls);

let store: AppStoreApi;
beforeEach(() => {
  store = makeProject();
});
afterEach(() => {
  resetCalibrateTool(store);
  measureTool.deactivate?.(ctxOf(store));
  closeCalibrationDialogs();
});

describe('constrainAngle (Shift, R-11)', () => {
  it('snaps to the nearest 45 degrees and keeps the length', () => {
    const from: Vec2 = { x: 10, y: 10 };
    const nearHorizontal = constrainAngle(from, { x: 110, y: 18 });
    expect(nearHorizontal.y).toBeCloseTo(10, 9);
    expect(nearHorizontal.x - 10).toBeCloseTo(Math.hypot(100, 8), 9);
    const diagonal = constrainAngle(from, { x: 60, y: 45 });
    expect(diagonal.x - 10).toBeCloseTo(diagonal.y - 10, 9);
    const vertical = constrainAngle(from, { x: 12, y: -90 });
    expect(vertical.x).toBeCloseTo(10, 9);
    expect(vertical.y).toBeLessThan(10);
  });

  it('a zero-length line stays put', () => {
    expect(constrainAngle({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
  });
});

describe('calibrate tool (R-11)', () => {
  it('two clicks open the length prompt with the line in raster px; the length sets the scale in one step', () => {
    click(calibrateTool, store, 100, 100);
    expect(calibratePhase()).toBe('first');
    expect(store.getState().toolOverlay).toMatchObject({ kind: 'calibrate', p1: { x: 100, y: 100 } });
    click(calibrateTool, store, 700, 100); // 600 px
    expect(calibratePhase()).toBe('asking');
    const prompt = calibrationUi.getState().length;
    expect(prompt?.p1).toEqual({ x: 100, y: 100 });
    expect(prompt?.p2).toEqual({ x: 700, y: 100 });

    if (prompt) submitLength(prompt, 500);
    const s = store.getState();
    expect(s.doc.calibration).toEqual({ p1: { x: 100, y: 100 }, p2: { x: 700, y: 100 }, lengthCm: 500 });
    expect(s.history.past.map((h) => h.label)).toEqual(['Set scale']);
    expect(calibrationUi.getState().length).toBeNull();
    expect(s.toolOverlay).toBeNull();
    expect(s.tool).toBe('select');
    expect(s.toasts.at(-1)?.text).toContain('1 px = 0.83 cm');
  });

  it('a drag from one end to the other works like two clicks', () => {
    const c = ctxOf(store);
    calibrateTool.onPointerDown?.(ptr(100, 100), c);
    calibrateTool.onPointerMove?.(ptr(400, 100), c);
    calibrateTool.onPointerUp?.(ptr(600, 100), c);
    expect(calibrationUi.getState().length?.p2).toEqual({ x: 600, y: 100 });
  });

  it('shows the rubber band while hovering and honours Shift', () => {
    click(calibrateTool, store, 100, 100);
    calibrateTool.onHover?.(ptr(300, 120, { shift: true }), ctxOf(store));
    const overlay = store.getState().toolOverlay;
    expect(overlay).toMatchObject({ kind: 'calibrate' });
    if (overlay?.kind === 'calibrate') expect(overlay.cursor?.y).toBeCloseTo(100, 6);
  });

  it('ignores a second click on the first point (a double click)', () => {
    click(calibrateTool, store, 100, 100);
    click(calibrateTool, store, 101, 101);
    expect(calibratePhase()).toBe('first');
    expect(calibrationUi.getState().length).toBeNull();
  });

  it('Esc starts over; a click after the prompt was dismissed draws a new line', () => {
    click(calibrateTool, store, 100, 100);
    expect(calibrateTool.cancel?.(ctxOf(store))).toBe(true);
    expect(calibratePhase()).toBe('idle');
    expect(store.getState().toolOverlay).toBeNull();
    expect(calibrateTool.cancel?.(ctxOf(store))).toBe(false); // nothing left to cancel: Esc falls through

    click(calibrateTool, store, 100, 100);
    click(calibrateTool, store, 400, 100);
    expect(calibrationUi.getState().length).not.toBeNull();
    closeCalibrationDialogs(); // dialog closed without the tool being told
    click(calibrateTool, store, 50, 50);
    expect(calibratePhase()).toBe('first');
    expect(store.getState().toolOverlay).toMatchObject({ p1: { x: 50, y: 50 } });
  });

  it('describes each step in the hint', () => {
    const s = store.getState();
    expect(calibrateTool.hint(s)).toContain('Step 1 of 2');
    click(calibrateTool, store, 100, 100);
    expect(calibrateTool.hint(store.getState())).toContain('Step 2 of 2');
    click(calibrateTool, store, 400, 100);
    expect(calibrateTool.hint(store.getState())).toContain('real length');
  });

  it('is undoable in one step, and the scale reaches the selectors', () => {
    const cal: Calibration = { p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 }, lengthCm: 500 };
    expect(applyCalibration(store, cal)).toBe(true);
    store.getState().undo();
    expect(store.getState().doc.calibration).toBeNull();
    store.getState().redo();
    expect(store.getState().doc.calibration).toEqual(cal);
  });

  it('a refused calibration (zero-length line) reports a toast and changes nothing', () => {
    expect(applyCalibration(store, { p1: { x: 5, y: 5 }, p2: { x: 5, y: 5 }, lengthCm: 100 })).toBe(false);
    expect(store.getState().doc.calibration).toBeNull();
    expect(store.getState().toasts.at(-1)?.kind).toBe('error');
  });
});

describe('magnifier (R-11)', () => {
  const bitmap = { width: 2000, height: 1500 } as unknown as ImageBitmap;
  const raster: RasterHandle = {
    widthPx: 2000,
    heightPx: 1500,
    full: { kind: 'single', bitmap },
    overview: { bitmap, scale: 0.25 },
    texture: { bitmap, scale: 0.25 },
  };

  /** What `drawCalibrateOverlay` asks the context to draw, for the overlay the tool has put in the store. */
  function paint(): { images: unknown[][] } {
    const images: unknown[][] = [];
    const state = { fillStyle: '', strokeStyle: '', lineWidth: 1, font: '' };
    const ctx = new Proxy(state as unknown as Ctx2D, {
      get(target, prop: string) {
        if (prop in target) return (target as unknown as Record<string, unknown>)[prop];
        if (prop === 'measureText') return (t: string) => ({ width: t.length * 6 });
        return (...args: unknown[]) => {
          if (prop === 'drawImage') images.push(args);
        };
      },
      set(target, prop: string, value) {
        (target as unknown as Record<string, unknown>)[prop] = value;
        return true;
      },
    });
    const overlay = store.getState().toolOverlay;
    if (overlay?.kind !== 'calibrate') throw new Error('no calibrate overlay');
    const input = { ...selectPlanInput(store.getState()), raster };
    const rc = { ctx, vp: new Viewport({ cx: 500, cy: 500, zoom: 1 }, 800, 600, 1), input, pxPerCssPx: 1 };
    drawCalibrateOverlay(rc as unknown as RenderContext, overlay);
    return { images };
  }

  it('follows the pointer before the first click, drawing 4x the plan pixels around it', () => {
    calibrateTool.onHover?.(ptr(500, 500), ctxOf(store));
    expect(store.getState().toolOverlay).toEqual({ kind: 'calibrate', p1: null, cursor: { x: 500, y: 500 } });
    setCursorWorld({ x: 500, y: 500 });
    const [image] = paint().images;
    // a 124 px window magnified 4x shows a 31 x 31 raster px square centred on the pointer (viewport zoom 1)
    expect(image?.slice(1, 5)).toEqual([484.5, 484.5, 31, 31]);
    setCursorWorld(null);
  });

  it('is hidden while the pointer is off the plan', () => {
    calibrateTool.onHover?.(ptr(500, 500), ctxOf(store));
    setCursorWorld(null);
    expect(paint().images).toEqual([]);
  });
});

describe('recalibration (R-13)', () => {
  const FIRST: Calibration = { p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 }, lengthCm: 500 };

  it('with traced content it asks for confirmation and shows the change; nothing happens before', () => {
    const project = makeProject({ calibration: FIRST, content: true });
    submitLength({ store: project, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 550);
    expect(project.getState().doc.calibration).toEqual(FIRST);
    expect(calibrationUi.getState().confirm?.cal.lengthCm).toBe(550);
    expect(calibrationUi.getState().length).toBeNull();

    const preview = previewRecalibration(project.getState().doc, { ...FIRST, lengthCm: 550 });
    expect(preview.ok && preview.report.k).toBeCloseTo(1.1, 9);
    // The preview did not touch the document.
    expect(project.getState().doc.walls.w1?.b.x).toBe(300);
  });

  it('confirming rescales the walls in one undo step and says what changed, with an Undo action', () => {
    const project = makeProject({ calibration: FIRST, content: true });
    expect(applyCalibration(project, { ...FIRST, lengthCm: 550 })).toBe(true);
    const s = project.getState();
    expect(s.doc.walls.w1?.b.x).toBeCloseTo(330, 9);
    expect(s.history.past.map((h) => h.label)).toEqual(['Recalibrate']);
    const toast = s.toasts.at(-1);
    expect(toast?.text).toContain('grows by 10.0 %');
    expect(toast?.action?.label).toBe('Undo');
    toast?.action?.run();
    expect(project.getState().doc.walls.w1?.b.x).toBe(300);
    expect(project.getState().doc.calibration).toEqual(FIRST);
  });

  it('the Undo of the toast does nothing but explain once another edit has happened since', () => {
    const project = makeProject({ calibration: FIRST, content: true });
    applyCalibration(project, { ...FIRST, lengthCm: 550 });
    const toast = project.getState().toasts.at(-1);
    project.getState().execute('Edit', (d) => {
      const w = d.walls.w1;
      if (w) w.thicknessCm = 20;
    });
    toast?.action?.run();
    const s = project.getState();
    expect(s.doc.calibration?.lengthCm).toBe(550);
    expect(s.doc.walls.w1?.thicknessCm).toBe(20);
    expect(s.history.past.map((h) => h.label)).toEqual(['Recalibrate', 'Edit']);
    expect(s.toasts.at(-1)?.text).toContain('edited the plan since');
  });

  it('applies at once when nothing was traced, or when the scale does not change', () => {
    const empty = makeProject({ calibration: FIRST });
    submitLength({ store: empty, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 550);
    expect(calibrationUi.getState().confirm).toBeNull();
    expect(empty.getState().doc.calibration?.lengthCm).toBe(550);

    const same = makeProject({ calibration: FIRST, content: true });
    submitLength({ store: same, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 500);
    expect(calibrationUi.getState().confirm).toBeNull();
    expect(same.getState().doc.walls.w1?.b.x).toBe(300);
  });

  it('refuses a scale that would leave the world, in the preview and in the op', () => {
    const project = makeProject({ calibration: FIRST, content: true });
    const huge = { ...FIRST, lengthCm: 500 * 1e6 };
    const preview = previewRecalibration(project.getState().doc, huge);
    expect(preview.ok).toBe(false);
    if (!preview.ok) expect(preview.message).toContain('outside the supported area');
    expect(applyCalibration(project, huge)).toBe(false);
    expect(project.getState().doc.calibration).toEqual(FIRST);
    expect(project.getState().history.past).toEqual([]);
  });

  it('reports removed walls in the preview', () => {
    const project = makeProject({ calibration: FIRST, content: true });
    const preview = previewRecalibration(project.getState().doc, { ...FIRST, lengthCm: 500 / 1000 });
    expect(preview.ok && preview.report.droppedWallIds).toEqual(['w1']);
    expect(idLength(project)).toEqual(['w1']);
  });

  it('the camera of the plan (raster px) is not touched', () => {
    const project = makeProject({ calibration: FIRST, content: true });
    project.getState().setCamera2D({ cx: 1000, cy: 700, zoom: 0.5 });
    applyCalibration(project, { ...FIRST, lengthCm: 550 });
    expect(project.getState().view.camera2D).toEqual({ cx: 1000, cy: 700, zoom: 0.5 });
  });
});

describe('measure tool (R-52 basic, R-11 AC)', () => {
  it('after calibrating 500 cm over 600 px, 600 px measures 500 cm +-1', () => {
    applyCalibration(store, { p1: { x: 100, y: 100 }, p2: { x: 700, y: 100 }, lengthCm: 500 });
    const s = store.getState().doc.calibration;
    expect(s).not.toBeNull();
    // World coordinates after calibration are cm: 600 raster px = 500 cm.
    const a = { x: 100 * (500 / 600), y: 100 * (500 / 600) };
    const b = { x: 700 * (500 / 600), y: 100 * (500 / 600) };
    click(measureTool, store, a.x, a.y);
    measureTool.onHover?.(ptr(b.x, b.y), ctxOf(store));
    expect(measureTool.hint(store.getState())).toContain('Measuring 500.0 cm (5.00 m)');
    click(measureTool, store, b.x, b.y);
    const overlay = store.getState().toolOverlay;
    expect(overlay).toMatchObject({ kind: 'measure', snapped: false });
    expect(measureTool.hint(store.getState())).toContain('500.0 cm (5.00 m)');
    if (overlay?.kind === 'measure' && overlay.a && overlay.b) {
      expect(Math.hypot(overlay.b.x - overlay.a.x, overlay.b.y - overlay.a.y)).toBeCloseTo(500, 6);
    }
  });

  it('a click after a finished measurement starts a new one; Esc clears', () => {
    click(measureTool, store, 0, 0);
    click(measureTool, store, 100, 0);
    click(measureTool, store, 10, 10);
    expect(store.getState().toolOverlay).toMatchObject({ a: { x: 10, y: 10 }, b: { x: 10, y: 10 } });
    expect(measureTool.cancel?.(ctxOf(store))).toBe(true);
    expect(store.getState().toolOverlay).toBeNull();
    expect(measureTool.cancel?.(ctxOf(store))).toBe(false);
  });

  it('the snap radius is 8 screen px, but never more than a few centimetres of plan', () => {
    expect(measureSnapToleranceCm(0.1)).toBeCloseTo(0.8, 9); // zoomed in: 8 px
    expect(measureSnapToleranceCm(4.2)).toBe(MEASURE_SNAP_MAX_CM); // 54 % zoom: 8 px would be 33 cm
    expect(MEASURE_SNAP_MAX_CM).toBeLessThanOrEqual(5);
  });

  it('formats centimetres below a metre, centimetres and metres above', () => {
    expect(formatDistance(42.04)).toBe('42.0 cm');
    expect(formatDistance(500.2)).toBe('500.2 cm (5.00 m)');
  });
});
