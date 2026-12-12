import { GLB_LIMITS } from '@hvm/domain';
import type { Group } from 'three';
import { countTriangles, GlbLoadError, loadGltf, prepareScene } from '../../view3d/models/normalize';

export interface AnalyzedModel {
  /** The default scene, cameras and lights dropped, skeletons in the bind pose. */
  root: Group;
  triangleCount: number;
  format: 'glb' | 'gltf';
  /** Non-fatal remarks shown above the size fields. */
  warnings: string[];
}

/** File name without its extension, kept inside the item-name length limit; "Model" when nothing is left. */
export function defaultModelName(fileName: string, maxLength: number): string {
  const base = fileName.replace(/\.(glb|gltf)$/i, '').trim();
  return (base.length > 0 ? base : 'Model').slice(0, maxLength);
}

/**
 * Everything the import dialog checks before it shows a preview: size, structure, extensions, parsing, triangle
 * budget (R-35, R-37). Throws `GlbLoadError` with the sentence the user should read; nothing is stored anywhere.
 */
export async function analyzeModelFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>): Promise<AnalyzedModel> {
  if (file.size > GLB_LIMITS.maxBytes) {
    throw new GlbLoadError(
      'too-large',
      `This file is ${(file.size / 1024 ** 2).toFixed(1)} MB; the limit is ${GLB_LIMITS.maxBytes / 1024 ** 2} MB.`,
    );
  }
  const buffer = await file.arrayBuffer();
  const root = prepareScene(await loadGltf(buffer));
  const triangleCount = countTriangles(root);
  if (triangleCount > GLB_LIMITS.maxTriangles) {
    throw new GlbLoadError(
      'too-many-triangles',
      `This model has ${triangleCount.toLocaleString('en')} triangles; the limit is ${GLB_LIMITS.maxTriangles.toLocaleString('en')}.`,
    );
  }
  const warnings: string[] = [];
  if (triangleCount > GLB_LIMITS.warnTriangles) {
    warnings.push(`This model has ${triangleCount.toLocaleString('en')} triangles and may slow down the 3D view.`);
  }
  const isGltfJson = /\.gltf$/i.test(file.name);
  return { root, triangleCount, format: isGltfJson ? 'gltf' : 'glb', warnings };
}
