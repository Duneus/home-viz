import { exportFileName } from '@hvm/domain';
import { type PerspectiveCamera, SRGBColorSpace, UnsignedByteType, Vector3, WebGLRenderTarget } from 'three';
import { downloadBlob } from '../export/download';
import type { ExportContext } from '../export/exportItems';
import { showToast } from '../ui/toastStore';
import { CAMERA_FOV_DEG, presetCamera } from './cameraPresets';
import { getSceneHandle, type SceneHandle, UI_LAYER } from './sceneHandle';
import { selectFramingBounds } from './sceneSelectors';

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

/** A pane narrower than this (width / height) is exported as a landscape picture instead. */
const MIN_EXPORT_ASPECT = 1.2;
/** Aspect ratio of the landscape picture that replaces a portrait or square pane. */
const LANDSCAPE_ASPECT = 3 / 2;

/**
 * The picture's size in CSS px before the scale factor: the pane itself when it is landscape; otherwise a 3:2 landscape
 * picture whose long side is the pane's long side (a tall portrait strip is mostly empty floor and ceiling).
 */
export function exportBaseSize(paneWidth: number, paneHeight: number): { width: number; height: number } {
  if (paneHeight <= 0 || paneWidth / paneHeight >= MIN_EXPORT_ASPECT) return { width: paneWidth, height: paneHeight };
  const long = Math.max(paneWidth, paneHeight);
  return { width: long, height: long / LANDSCAPE_ASPECT };
}

/** The camera to render with: the live one, or (a different picture shape) the same view direction re-fitted to the apartment. */
function exportCamera(handle: SceneHandle, store: ExportContext['store'], aspect: number): PerspectiveCamera {
  const camera = handle.camera.clone();
  if (Math.abs(camera.aspect - aspect) < 1e-3) return camera;
  handle.camera.updateMatrixWorld();
  const back = handle.camera.getWorldDirection(new Vector3()).negate(); // target -> camera
  const framed = presetCamera('fit', selectFramingBounds(store.getState()), {
    fovDeg: camera.fov || CAMERA_FOV_DEG,
    aspect,
    currentDirection: [back.x, back.y, back.z],
  });
  camera.aspect = aspect;
  camera.position.set(...framed.position);
  camera.up.set(0, 1, 0);
  camera.lookAt(new Vector3(...framed.target));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

/** Renders the scene from `camera` into an off-screen target, without the UI layer. */
async function renderPng(handle: SceneHandle, camera: PerspectiveCamera, size: ExportSize): Promise<Blob> {
  const { gl, scene } = handle;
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
    target.dispose();
    handle.invalidate();
  }
}

/** R-64: the current view at 1x/2x/4x of the pane (landscape: a tall pane becomes a 3:2 picture), capped to the GPU limits (shown), without selection or gizmos. */
export async function export3dPng(ctx: ExportContext): Promise<void> {
  const handle = getSceneHandle();
  if (!handle) {
    showToast({ message: 'Open the 3D view (Split or 3D) to export it as a picture.', kind: 'info' });
    return;
  }
  const pane = handle.gl.domElement.getBoundingClientRect();
  const base = exportBaseSize(pane.width, pane.height);
  const size = exportSize(base.width, base.height, chosenScale, gpuLimitPx(handle));
  const state = ctx.store.getState();
  const layoutName = state.view.activeLayoutId ? (state.doc.layouts[state.view.activeLayoutId]?.name ?? '') : '';
  const camera = exportCamera(handle, ctx.store, size.width / size.height);
  const blob = await renderPng(handle, camera, size);
  downloadBlob(blob, exportFileName(ctx.projectName, layoutName, '3d', new Date()));
  const note = size.capped ? ` (capped from ${chosenScale}x by the graphics card limit)` : '';
  showToast({ message: `3D picture saved: ${size.width} x ${size.height} px${note}.`, kind: 'success' });
}
