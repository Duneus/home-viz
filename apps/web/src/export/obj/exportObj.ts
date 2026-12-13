import { exportFileName, type Placement } from '@hvm/domain';
import { Texture } from 'three';
import { Zip, ZipDeflate, ZipPassThrough } from 'three/addons/libs/fflate.module.js';
import { selectActivePlacements, selectCmPerPx, selectGeometry, selectRenderDoc } from '../../store/selectors';
import type { AppState } from '../../store/store';
import { dismissToastByKey, showToast } from '../../ui/toastStore';
import { sceneBounds } from '../../view3d/cameraPresets';
import { type ModelCacheState, modelCache, modelPhase } from '../../view3d/models/cache';
import type { ModelTemplate } from '../../view3d/models/template';
import { getSceneHandle } from '../../view3d/sceneHandle';
import { downloadBlob } from '../download';
import type { ExportContext } from '../exportItems';
import { fitFloor, type ObjSceneInput } from './buildExportScene';
import type { TextureFile } from './materials';
import { createModelExport } from './modelExport';
import { encodeModelTextures, encodePng } from './textures';

const APP_NAME = 'Home Viz Maker';
/** How long to wait for the models and the plan picture to finish loading before giving up. */
const READY_TIMEOUT_MS = 20_000;
const READY_POLL_MS = 100;
/** The UI gets the main thread back after this much work in one go. */
const SLICE_MS = 12;
/** Text is handed to the compressor in pieces of about this many characters. */
const PIECE_CHARS = 256 * 1024;

/** Model placements whose file is still being fetched or parsed (not missing: those export as boxes). */
function pendingModels(placements: readonly Placement[], states: ModelCacheState['states']): number {
  return placements.filter((p) => p.kind === 'model' && modelPhase(states, p) === 'pending').length;
}

const planIsLoading = (s: AppState): boolean =>
  s.doc.settings.floorShowsPlan && s.plan !== null && s.rasterStatus === 'loading';

/** Resolves when every model and the plan picture are ready; false after `READY_TIMEOUT_MS`. */
async function sceneIsReady(ctx: ExportContext): Promise<boolean> {
  const busy = (): boolean => {
    const s = ctx.store.getState();
    return pendingModels(selectActivePlacements(s), modelCache.getState().states) > 0 || planIsLoading(s);
  };
  if (!busy()) return true;
  showToast({ message: 'Waiting for the 3D models to finish loading...', kind: 'info', key: 'obj-export-wait' });
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (busy()) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
  }
  return true;
}

/** Gives the main thread back when a slice of work has run for `SLICE_MS`. */
function sliceYielder(): () => Promise<void> {
  let sliceStart = performance.now();
  return async () => {
    if (performance.now() - sliceStart < SLICE_MS) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    sliceStart = performance.now();
  };
}

const formatBytes = (n: number): string =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export interface ObjZip {
  blob: Blob;
  fileName: string;
  items: number;
  placeholders: number;
  /** Milliseconds from the start of the build to the finished zip. */
  buildMs: number;
}

/** Everything in the zip, built while the page stays responsive. */
async function buildZip(
  input: ObjSceneInput,
  meta: { projectName: string; layoutName: string; date: Date; zipName: string },
  textures: ReadonlyMap<Texture, TextureFile>,
): Promise<ObjZip> {
  const started = performance.now();
  const baseName = meta.zipName.replace(/\.zip$/, '');
  const model = createModelExport(input, { appName: APP_NAME, ...meta, baseName }, textures);
  const parts: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, data) => {
    if (err) failure = err;
    else parts.push(data);
  });
  const encoder = new TextEncoder();
  const yieldNow = sliceYielder();

  const obj = new ZipDeflate(`${baseName}.obj`, { level: 3 });
  zip.add(obj);
  let piece = '';
  for (const chunk of model.chunks) {
    piece += chunk;
    if (piece.length >= PIECE_CHARS) {
      obj.push(encoder.encode(piece));
      piece = '';
      await yieldNow();
    }
  }
  obj.push(encoder.encode(piece), true);
  await yieldNow();

  const { mtl, textures: used, stats } = model.finish();
  const mtlFile = new ZipDeflate(`${baseName}.mtl`);
  zip.add(mtlFile);
  mtlFile.push(encoder.encode(mtl), true);
  for (const texture of used) {
    const file = new ZipPassThrough(texture.fileName); // PNG is compressed already
    zip.add(file);
    file.push(texture.data, true);
    await yieldNow();
  }
  zip.end();
  if (failure) throw failure;
  return {
    blob: new Blob(parts as BlobPart[], { type: 'application/zip' }),
    fileName: meta.zipName,
    items: stats.items,
    placeholders: stats.placeholders,
    buildMs: performance.now() - started,
  };
}

/** Header "3D model (.obj)": a zip of the OBJ, its MTL and the textures, for Blender, SketchUp and the like. */
export async function exportObj(ctx: ExportContext): Promise<void> {
  if (!getSceneHandle()) {
    showToast({ message: 'Open the 3D view (Split or 3D) to export the 3D model.', kind: 'info' });
    return;
  }
  if (!(await sceneIsReady(ctx))) {
    throw new Error('the 3D models are still loading. Try again in a moment');
  }
  const state = ctx.store.getState();
  const doc = selectRenderDoc(state);
  const geometry = selectGeometry(state);
  const placements = selectActivePlacements(state);
  if (Object.keys(geometry.solids).length === 0 && placements.length === 0) {
    showToast({ message: 'Nothing to export yet: draw the walls or add items first.', kind: 'info' });
    return;
  }
  const date = new Date();
  const layoutName = state.view.activeLayoutId ? (doc.layouts[state.view.activeLayoutId]?.name ?? '') : '';
  const zipName = exportFileName(ctx.projectName, layoutName, 'obj', date);
  const baseName = zipName.replace(/\.zip$/, '');

  const templates = new Map<string, ModelTemplate>();
  for (const [id, model] of Object.entries(modelCache.getState().states)) {
    if (model.status === 'ready') templates.set(id, model.template);
  }
  const used = new Set(placements.flatMap((p) => (p.modelAssetId ? [p.modelAssetId] : [])));
  const textures = await encodeModelTextures(
    [...templates].filter(([id]) => used.has(id)).map(([, t]) => t),
    baseName,
  );

  const scale = selectCmPerPx(state);
  let plan: { texture: Texture; widthM: number; depthM: number } | null = null;
  if (doc.settings.floorShowsPlan && state.raster && scale) {
    // The 3D texture was uploaded upside down for the GPU (A§7.8); drawn flipped it is the plan as imported.
    const png = await encodePng(state.raster.texture.bitmap, 4096, true);
    if (png) {
      const texture = new Texture();
      textures.set(texture, { fileName: `${baseName}-floor-plan.png`, data: png });
      plan = { texture, widthM: (state.raster.widthPx * scale) / 100, depthM: (state.raster.heightPx * scale) / 100 };
    }
  }

  const bounds = sceneBounds(geometry, doc.walls, placements);
  const input: ObjSceneInput = {
    placements,
    geometry,
    walls: doc.walls,
    templates,
    floor: fitFloor(bounds, doc.settings.floorColor, plan),
  };
  const zip = await buildZip(input, { projectName: ctx.projectName, layoutName, date, zipName }, textures);
  downloadBlob(zip.blob, zip.fileName);
  dismissToastByKey('obj-export-wait');
  const missing = zip.placeholders > 0 ? `; ${zip.placeholders} model file(s) were missing and became boxes` : '';
  showToast({
    message: `3D model saved: ${zip.items} ${zip.items === 1 ? 'item' : 'items'}, ${formatBytes(zip.blob.size)} (${zip.fileName})${missing}.`,
    kind: 'success',
    key: 'obj-export-done',
  });
}
