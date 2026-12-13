import type { Texture } from 'three';
import { buildExportObjects, type ObjSceneInput, type ObjSceneStats } from './buildExportScene';
import { MaterialRegistry, type TextureFile } from './materials';
import { type ObjStats, writeObj } from './objWriter';

export interface ModelMeta {
  appName: string;
  projectName: string;
  layoutName: string;
  date: Date;
  /** File name stem: `<baseName>.obj`, `<baseName>.mtl`. */
  baseName: string;
}

export interface ModelExport {
  /** The OBJ text in pieces. Pull it to the end first; `finish` is valid only afterwards. */
  chunks: Generator<string, unknown>;
  finish(): { mtl: string; textures: TextureFile[]; stats: ObjStats & ObjSceneStats; materials: number };
}

/** A header line must stay one line, whatever the user typed into a name. */
const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

/** The OBJ and MTL of one layout. Pure data in, text out: no renderer, no DOM, the live scene is never touched. */
export function createModelExport(
  input: ObjSceneInput,
  meta: ModelMeta,
  /** Image files by the texture materials refer to (the floor's plan picture, model textures). */
  textures: ReadonlyMap<Texture, TextureFile> = new Map(),
): ModelExport {
  const header = [
    `${meta.appName} - 3D model export`,
    `Project: ${oneLine(meta.projectName)}`,
    `Layout: ${oneLine(meta.layoutName)}`,
    'Units: metres, Y-up',
    `Date: ${meta.date.toISOString()}`,
  ];
  const registry = new MaterialRegistry(textures);
  const sceneStats: ObjSceneStats = { items: 0, placeholders: 0 };
  const stats: ObjStats = { objects: 0, vertices: 0, triangles: 0 };
  return {
    chunks: writeObj(header, `${meta.baseName}.mtl`, buildExportObjects(input, sceneStats), registry, stats),
    finish: () => ({
      mtl: registry.mtl(header),
      textures: registry.usedTextureFiles(),
      stats: { ...stats, ...sceneStats },
      materials: registry.count,
    }),
  };
}

/** The whole export as strings; the synchronous twin of what `exportObj` streams into the zip (tests, small scenes). */
export function exportModelToStrings(
  input: ObjSceneInput,
  meta: ModelMeta,
  textures?: ReadonlyMap<Texture, TextureFile>,
): { obj: string; mtl: string; textures: TextureFile[]; stats: ReturnType<ModelExport['finish']>['stats'] } {
  const model = createModelExport(input, meta, textures);
  let obj = '';
  for (const chunk of model.chunks) obj += chunk;
  const { mtl, textures: files, stats } = model.finish();
  return { obj, mtl, textures: files, stats };
}
