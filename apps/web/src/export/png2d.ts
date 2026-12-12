import { exportFileName } from '@hvm/domain';
import { decorLayout, exportBounds } from '../plan2d/layers/exportDecor';
import { selectPlanInput } from '../plan2d/planInput';
import { PlanRenderer } from '../plan2d/renderer';
import type { PlanRenderInput } from '../plan2d/types';
import { Viewport } from '../plan2d/viewport';
import type { AppState } from '../store/store';
import { showToast } from '../ui/toastStore';
import { downloadBlob } from './download';
import type { ExportContext } from './exportItems';
import { askPng2dOptions } from './Png2dDialog';
import { MAX_PNG2D_SIDE_PX, type Png2dOptions, type Png2dSize, png2dSize } from './png2dOptions';

let chosen: Png2dOptions = { image: true, labels: true, legend: true, pxPerCm: 2 };
export const getPng2dOptions = (): Png2dOptions => chosen;

function measureContext(): OffscreenCanvasRenderingContext2D {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the picture (no 2D canvas).');
  return ctx;
}

/** What the headless renderer paints: the committed layout, nothing selected, no tool overlay, no proposal (R-21). */
export function exportInput(state: AppState, options: Png2dOptions, title: string): PlanRenderInput {
  const base = selectPlanInput(state);
  return {
    ...base,
    step: 'furnish',
    selection: { kind: 'none' },
    hover: null,
    overlay: null,
    gestureMeta: null,
    proposal: null,
    showMask: false,
    planHidden: !options.image,
    rasterPlaceholder: null,
    gridCm: null,
    decor: { labels: options.labels, legend: options.legend, title, scaleBar: true },
  };
}

/** Size of the picture for `options`, for the dialog's preview line. */
export function estimatePng2dSize(state: AppState, options: Png2dOptions, title: string): Png2dSize {
  const layout = decorLayout(measureContext(), exportInput(state, options, title));
  return png2dSize(layout.width, layout.height, options.pxPerCm);
}

/** The whole picture on an OffscreenCanvas: a headless PlanRenderer with `decor`, on white. */
async function render(input: PlanRenderInput, pxPerCm: number): Promise<{ blob: Blob; size: Png2dSize }> {
  const cmPerPx = input.cmPerPx ?? 1;
  const layout = decorLayout(measureContext(), input);
  const size = png2dSize(layout.width, layout.height, pxPerCm);
  const canvas = new OffscreenCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the picture (no 2D canvas).');

  // One CSS px per cm of plan: the plan bounds land on `layout.plan`.
  const { min } = exportBounds(input);
  const viewport = new Viewport(
    {
      cx: (min.x + (layout.width / 2 - layout.plan.x)) / cmPerPx,
      cy: (min.y + (layout.height / 2 - layout.plan.y)) / cmPerPx,
      zoom: cmPerPx,
    },
    layout.width,
    layout.height,
    cmPerPx,
  );
  new PlanRenderer(viewport).paint(input, 'all', { raster: ctx, scene: ctx }, size.effectivePxPerCm);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.width, size.height);
  return { blob: await canvas.convertToBlob({ type: 'image/png' }), size };
}

/**
 * R-63: asks for the options (plan image, labels, legend, 1/2/4 px per cm), renders the current layout and downloads
 * `<project>-<layout>-2d-YYYYMMDD.png` (R-66). The scale bar and the title are always on.
 */
export async function export2dPng(ctx: ExportContext): Promise<void> {
  const state = ctx.store.getState();
  const layoutId = state.view.activeLayoutId;
  const layoutName = layoutId ? (state.doc.layouts[layoutId]?.name ?? '') : '';
  if (selectPlanInput(state).cmPerPx === null) {
    showToast({ message: 'Set the scale first: the picture needs real sizes.', kind: 'info' });
    return;
  }
  const title = `${ctx.projectName} — ${layoutName}`;
  const picked = await askPng2dOptions(chosen, (o) => estimatePng2dSize(ctx.store.getState(), o, title));
  if (!picked) return;
  chosen = picked;

  const { blob, size } = await render(exportInput(ctx.store.getState(), picked, title), picked.pxPerCm);
  downloadBlob(blob, exportFileName(ctx.projectName, layoutName, '2d', new Date()));
  const note = size.capped ? ` (capped from ${picked.pxPerCm} px/cm at ${MAX_PNG2D_SIDE_PX} px)` : '';
  showToast({
    message: `2D picture saved: ${size.width} x ${size.height} px, ${Math.round(size.effectivePxPerCm * 100) / 100} px per cm${note}.`,
    kind: 'success',
  });
}
