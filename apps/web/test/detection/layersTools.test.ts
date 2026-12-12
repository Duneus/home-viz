import { describe, expect, it, vi } from 'vitest';
import { buildProposal } from '../../src/detection/proposal';
import { addsNewColor, medianColor } from '../../src/detection/sampleColor';
import { detectRegionTool } from '../../src/editor/tools/detectRegion';
import { eyedropperTool } from '../../src/editor/tools/eyedropper';
import type { PointerInput, ToolContext } from '../../src/editor/tools/types';
import { maskLayer } from '../../src/plan2d/layers/mask';
import { proposalLayer } from '../../src/plan2d/layers/proposal';
import { selectPlanInput } from '../../src/plan2d/planInput';
import type { Ctx2D, Layer, PlanRenderInput } from '../../src/plan2d/types';
import { Viewport } from '../../src/plan2d/viewport';
import type { AppStoreApi } from '../../src/store/store';
import { detectStore, roomResult, wallOf } from './support';

vi.mock('../../src/detection/sampleColor', async (orig) => ({
  ...(await orig<typeof import('../../src/detection/sampleColor')>()),
  sampleRasterColor: vi.fn(() => [30, 30, 30]),
}));

type Call = [name: string, ...args: unknown[]];
function fakeCtx(): { ctx: Ctx2D; calls: Call[] } {
  const calls: Call[] = [];
  const target: Record<string, unknown> = { canvas: { width: 800, height: 600 } };
  const ctx = new Proxy(target, {
    get: (t, name: string) =>
      name in t
        ? t[name]
        : name === 'measureText'
          ? () => ({ width: 30 })
          : (...args: unknown[]) => calls.push([name, ...args]),
    set: (t, name: string, value) => {
      t[name] = value;
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, calls };
}
const vp = new Viewport({ cx: 200, cy: 150, zoom: 1 }, 800, 600, 1);
function draw(layer: Layer, input: PlanRenderInput) {
  const { ctx, calls } = fakeCtx();
  layer.draw({ ctx, vp, input, pxPerCssPx: 1 });
  return (name: string) => calls.filter((c) => c[0] === name).length;
}

function withProposal(result = roomResult(), shownAnyway = false) {
  const store = detectStore();
  const s = store.getState();
  const proposal = buildProposal({
    result,
    params: s.detectionUi.draftParams,
    maskPreview: {
      bitmap: { width: 10, height: 10 } as ImageBitmap,
      toWorld: { cmPerWorkPx: 1.5, originCm: { x: 0, y: 0 } },
    },
    calibrationAtRun: s.doc.calibration as never,
    wallHeightCm: 260,
  });
  s.setProposal({ ...proposal, shownAnyway });
  return { store, input: selectPlanInput(store.getState()) };
}

describe('proposal layer (R-17)', () => {
  it('draws walls blue and the uncertain one orange dashed, a red dot per loose end, a dashed outline per suggested opening', () => {
    const count = draw(proposalLayer, withProposal().input);
    expect(count('fill')).toBe(4); // blue walls, orange walls, suggested opening, the loose-end dot
    expect(count('arc')).toBe(1); // one loose end (w3.b)
    expect(draw(proposalLayer, withProposal().input)('setLineDash')).toBeGreaterThan(0);
  });

  it('hides a failed run until "Show anyway", never draws in an export and tolerates a missing solid', () => {
    const failed = roomResult({ outcome: 'failed', failureReason: 'low-coverage' });
    expect(draw(proposalLayer, withProposal(failed).input)('fill')).toBe(0);
    expect(draw(proposalLayer, withProposal(failed, true).input)('fill')).toBeGreaterThan(0);
    const { input } = withProposal();
    expect(
      draw(proposalLayer, { ...input, decor: { labels: false, legend: false, title: null, scaleBar: false } })('fill'),
    ).toBe(0);
    const tiny = roomResult();
    tiny.walls.push(wallOf('tiny', [900, 900], [900.3, 900]));
    expect(() => draw(proposalLayer, withProposal(tiny).input)).not.toThrow();
  });
});

describe('mask layer', () => {
  it('draws the worker-built bitmap only when asked for', () => {
    const { input } = withProposal();
    expect(draw(maskLayer, { ...input, showMask: false })('drawImage')).toBe(0);
    expect(draw(maskLayer, { ...input, showMask: true })('drawImage')).toBe(1);
    expect(draw(maskLayer, { ...input, showMask: true, proposal: null })('drawImage')).toBe(0);
  });
});

const ptr = (x: number, y: number): PointerInput => ({
  world: { x, y },
  screen: { x, y },
  button: 0,
  shift: false,
  alt: false,
  mod: false,
  cmPerScreenPx: 1,
  view: '2d',
});
const ctxOf = (store: AppStoreApi): ToolContext => ({ store, hitTest: () => null, requestText: () => {} });

describe('detect-region tool (R-16)', () => {
  it('a drag sets the ROI in raster px, clamped to the plan, and returns to Select', () => {
    const store = detectStore();
    store.getState().setTool('detect-region');
    const c = ctxOf(store);
    detectRegionTool.onPointerDown?.(ptr(200, 100), c);
    detectRegionTool.onPointerMove?.(ptr(600, 400), c);
    expect(store.getState().toolOverlay).toMatchObject({
      kind: 'region',
      a: { x: 200, y: 100 },
      b: { x: 600, y: 400 },
    });
    detectRegionTool.onPointerUp?.(ptr(5000, 400), c); // dragged beyond the plan edge (1000 x 800)
    expect(store.getState().detectionUi.draftParams.roiPx).toEqual({ x: 200, y: 100, width: 800, height: 300 });
    expect(store.getState().tool).toBe('select');
  });

  it('a tiny box is refused with a message and keeps the old region', () => {
    const store = detectStore();
    const before = store.getState().detectionUi.draftParams.roiPx;
    store.getState().setTool('detect-region');
    detectRegionTool.onPointerDown?.(ptr(200, 100), ctxOf(store));
    detectRegionTool.onPointerUp?.(ptr(230, 120), ctxOf(store));
    expect(store.getState().detectionUi.draftParams.roiPx).toEqual(before);
    expect(store.getState().toasts.at(-1)?.text).toMatch(/too small/);
  });

  it('Esc during a drag drops the box', () => {
    const store = detectStore();
    store.getState().setTool('detect-region');
    detectRegionTool.onPointerDown?.(ptr(200, 100), ctxOf(store));
    expect(detectRegionTool.cancel?.(ctxOf(store))).toBe(true);
    expect(store.getState().toolOverlay).toBeNull();
    expect(detectRegionTool.cancel?.(ctxOf(store))).toBe(false);
  });
});

describe('eyedropper (R-16)', () => {
  it('adds the sampled colour once, ignores a near-duplicate, and keeps the tool active', () => {
    const store = detectStore();
    store.getState().setRaster({ widthPx: 1000, heightPx: 800 } as never, 'ready');
    store.getState().setTool('eyedropper');
    eyedropperTool.onPointerDown?.(ptr(10, 10), ctxOf(store));
    eyedropperTool.onPointerDown?.(ptr(11, 10), ctxOf(store));
    expect(store.getState().detectionUi.draftParams.colorSamples).toEqual([[30, 30, 30]]);
    expect(store.getState().tool).toBe('eyedropper');
  });

  it('median colour shrugs off an anti-aliased edge pixel', () => {
    const px = [20, 20, 20, 255, 20, 20, 20, 255, 255, 255, 255, 255];
    expect(medianColor(px)).toEqual([20, 20, 20]);
    expect(addsNewColor([[20, 20, 20]], [24, 20, 20])).toBe(false);
    expect(addsNewColor([[20, 20, 20]], [120, 120, 120])).toBe(true);
  });
});
