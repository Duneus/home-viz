import { exportFileName } from '@hvm/domain';
import { SRGBColorSpace, UnsignedByteType, WebGLRenderTarget } from 'three';
import { downloadBlob } from '../export/download';
import type { ExportContext } from '../export/exportItems';
import { showToast } from '../ui/toastStore';
import { getSceneHandle, type SceneHandle, UI_LAYER } from './sceneHandle';

export type Export3dScale = 1 | 2 | 4;
export const EXPORT3D_SCALES: readonly Export3dScale[] = [1, 2, 4];

/** Hard ceiling of the longest side, besides the GPU limits (a 8000 x 8000 RGBA buffer is 256 MB). */
const MAX_EXPORT_SIDE_PX = 8000;
const MSAA_SAMPLES = 4;

let chosenScale: Export3dScale = 2;
export const getExport3dScale = (): Export3dScale => chosenScale;
export const setExport3dScale = (scale: Export3dScale): void => {
  chosenScale = scale;
};

export interface ExportSize {
  width: number;
  height: number;
  /** The scale actually used: lower than requested when the GPU or the ceiling capped it. */
  effectiveScale: number;
  capped: boolean;
}

/** `scale` times the canvas size, shrunk (keeping the aspect ratio) until the longest side fits `maxSidePx` (R-64). */
export function exportSize(canvasWidth: number, canvasHeight: number, scale: number, maxSidePx: number): ExportSize {
  const longest = Math.max(canvasWidth, canvasHeight, 1);
  const effectiveScale = Math.min(scale, maxSidePx / longest);
  return {
    width: Math.max(1, Math.round(canvasWidth * effectiveScale)),
    height: Math.max(1, Math.round(canvasHeight * effectiveScale)),
    effectiveScale,
    capped: effectiveScale < scale,
  };
}

function gpuLimitPx(handle: SceneHandle): number {
  const ctx = handle.gl.getContext();
  const renderbuffer = Number(ctx.getParameter(ctx.MAX_RENDERBUFFER_SIZE)) || MAX_EXPORT_SIDE_PX;
  return Math.min(MAX_EXPORT_SIDE_PX, handle.gl.capabilities.maxTextureSize, renderbuffer);
}

/** R-66, with a local fallback while the domain's `exportFileName` is still a stub (WP-07). */
function fileNameOf(project: string, layout: string, date: Date): string {
  try {
    return exportFileName(project, layout, '3d', date);
  } catch {
    const slug = (s: string) =>
      s
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'untitled';
    const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    return `${slug(project)}-${slug(layout)}-3d-${ymd}.png`;
  }
}

/** Renders the live scene from the current camera into an off-screen target, without the UI layer. */
async function renderPng(handle: SceneHandle, size: ExportSize): Promise<Blob> {
  const { gl, scene, camera } = handle;
  const { width, height } = size;
  const target = new WebGLRenderTarget(width, height, { samples: MSAA_SAMPLES, type: UnsignedByteType });
  target.texture.colorSpace = SRGBColorSpace;
  const previousTarget = gl.getRenderTarget();
  try {
    camera.layers.disable(UI_LAYER);
    gl.setRenderTarget(target);
    gl.render(scene, camera);
    gl.setRenderTarget(previousTarget);
    const pixels = new Uint8Array(width * height * 4);
    gl.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    // WebGL rows run bottom-up: flip while copying into the canvas image.
    const image = new ImageData(width, height);
    const rowBytes = width * 4;
    for (let y = 0; y < height; y++) {
      image.data.set(pixels.subarray((height - 1 - y) * rowBytes, (height - y) * rowBytes), y * rowBytes);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.putImageData(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
    );
  } finally {
    gl.setRenderTarget(previousTarget);
    camera.layers.enable(UI_LAYER);
    target.dispose();
    handle.invalidate();
  }
}

/** R-64: the current camera at 1x/2x/4x of the canvas, capped to the GPU limits (shown), without selection or gizmos. */
export async function export3dPng(ctx: ExportContext): Promise<void> {
  const handle = getSceneHandle();
  if (!handle) {
    showToast({ message: 'Open the 3D view (Split or 3D) to export it as a picture.', kind: 'info' });
    return;
  }
  const { width, height } = handle.gl.domElement.getBoundingClientRect();
  const size = exportSize(width, height, chosenScale, gpuLimitPx(handle));
  const state = ctx.store.getState();
  const layoutName = state.view.activeLayoutId ? (state.doc.layouts[state.view.activeLayoutId]?.name ?? '') : '';
  const blob = await renderPng(handle, size);
  downloadBlob(blob, fileNameOf(ctx.projectName, layoutName, new Date()));
  const note = size.capped ? ` (capped from ${chosenScale}x by the graphics card limit)` : '';
  showToast({ message: `3D picture saved: ${size.width} x ${size.height} px${note}.`, kind: 'success' });
}
