import { type Box3Like, type DimsCm, GLB_LIMITS, normalizationTransform, type Quat, type Vec3 } from '@hvm/domain';
import { checkGltfJson, readGlbJson, SUPPORTED_REQUIRED_EXTENSIONS } from '@hvm/shared';
import { Box3, Group, Matrix4, type Mesh, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Why a model file was refused. The error's `message` is what the user reads. */
export type GlbFailure =
  | 'too-large'
  | 'corrupt'
  | 'not-gltf2'
  | 'external-refs'
  | 'unsupported-extension'
  | 'empty'
  | 'too-many-triangles';

export class GlbLoadError extends Error {
  override readonly name = 'GlbLoadError';
  constructor(
    readonly reason: GlbFailure,
    message: string,
  ) {
    super(message);
  }
}

/** The Draco decoder is vendored by `scripts/copy-vendor.mjs` (R-04: no CDN). */
export const DRACO_DECODER_PATH = '/vendor/draco/gltf/';

let dracoLoader: DRACOLoader | null = null;

function usesDraco(json: unknown): boolean {
  if (typeof json !== 'object' || json === null) return false;
  const used = (json as { extensionsUsed?: unknown }).extensionsUsed;
  return Array.isArray(used) && used.includes('KHR_draco_mesh_compression');
}

function loaderFor(json: unknown): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  if (usesDraco(json)) {
    dracoLoader ??= new DRACOLoader().setDecoderPath(DRACO_DECODER_PATH);
    loader.setDRACOLoader(dracoLoader);
  }
  return loader;
}

const GLB_MAGIC = 0x46546c67;

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Pre-checks the bytes (size, glTF 2.0, no external references, no KTX2 or other unsupported required extension)
 * and parses them with three's GLTFLoader (Draco and meshopt decoders wired locally). Throws `GlbLoadError`.
 */
export async function loadGltf(buf: ArrayBuffer): Promise<GLTF> {
  if (buf.byteLength > GLB_LIMITS.maxBytes) {
    throw new GlbLoadError(
      'too-large',
      `This file is ${(buf.byteLength / 1024 ** 2).toFixed(1)} MB; the limit is ${GLB_LIMITS.maxBytes / 1024 ** 2} MB.`,
    );
  }
  const bytes = new Uint8Array(buf);
  let json: unknown;
  let source: ArrayBuffer | string;
  if (bytes.length >= 4 && new DataView(buf).getUint32(0, true) === GLB_MAGIC) {
    json = readGlbJson(bytes);
    if (json === null) throw new GlbLoadError('corrupt', "Couldn't read this 3D file (the GLB header is damaged).");
    source = buf;
  } else {
    try {
      source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      json = JSON.parse(source);
    } catch {
      throw new GlbLoadError('corrupt', "Couldn't read this 3D file (it is not a GLB or glTF file).");
    }
  }
  const check = checkGltfJson(json);
  if (!check.ok) {
    if (check.reason === 'external-refs') {
      throw new GlbLoadError('external-refs', 'This .gltf references external files. Export as .glb instead.');
    }
    if (check.reason === 'unsupported-extension') {
      const ext = check.extension ?? 'an unknown extension';
      throw new GlbLoadError(
        'unsupported-extension',
        ext === 'KHR_texture_basisu'
          ? 'This model uses KTX2 textures (KHR_texture_basisu), which are not supported. Export it with PNG or JPEG textures.'
          : `This model requires the extension ${ext}, which is not supported. Supported: ${SUPPORTED_REQUIRED_EXTENSIONS.join(', ')}.`,
      );
    }
    throw new GlbLoadError('not-gltf2', "Couldn't read this 3D file (only glTF 2.0 is supported).");
  }
  try {
    return await loaderFor(json).parseAsync(source, '');
  } catch (e) {
    throw new GlbLoadError('corrupt', `Couldn't read this 3D file (${describe(e)}).`);
  }
}

function meshesOf(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  return meshes;
}

/**
 * Step 1 (R-35): the default scene without cameras and lights, every skeleton in its bind pose (so a model exported
 * mid-animation is measured and drawn in its rest shape). Throws `GlbLoadError('empty')` when nothing is drawable.
 */
export function prepareScene(gltf: Pick<GLTF, 'scene' | 'scenes'>): Group {
  const scene = gltf.scene ?? gltf.scenes[0];
  if (!scene) throw new GlbLoadError('empty', 'This file contains no 3D scene.');
  const drop: Object3D[] = [];
  scene.traverse((o) => {
    if ((o as { isCamera?: boolean }).isCamera || (o as { isLight?: boolean }).isLight) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  scene.updateMatrixWorld(true);
  for (const mesh of meshesOf(scene)) (mesh as SkinnedMesh).skeleton?.pose();
  scene.updateMatrixWorld(true);
  if (countTriangles(scene) === 0) throw new GlbLoadError('empty', 'This file contains no 3D geometry.');
  return scene;
}

/** Number of triangles (indexed or not) of every mesh under `root`. */
export function countTriangles(root: Object3D): number {
  let n = 0;
  for (const mesh of meshesOf(root)) {
    const g = mesh.geometry;
    n += Math.floor((g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3);
  }
  return n;
}

const scratchV = new Vector3();

/**
 * Steps 2-3: the exact bounding box (metres) of `root` after rotating it by `q`, from vertices (skinned and morphed
 * meshes through `getVertexPosition`; the bind pose after `prepareScene`). `root` is not modified and its parents are
 * ignored, so it can be measured while it sits inside a normalisation wrapper.
 */
export function orientedBox(root: Object3D, q: Quat): Box3Like {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const rotation = new Matrix4().makeRotationFromQuaternion(new Quaternion(q[0], q[1], q[2], q[3]));
  const box = new Box3();
  for (const mesh of meshesOf(root)) {
    const position = mesh.geometry.getAttribute('position');
    if (!position) continue;
    // vertex -> root frame -> the root's own local transform -> orientation
    const m = new Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
    m.premultiply(root.matrix).premultiply(rotation);
    for (let i = 0; i < position.count; i++) {
      mesh.getVertexPosition(i, scratchV);
      box.expandByPoint(scratchV.applyMatrix4(m));
    }
  }
  if (box.isEmpty()) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min: box.min.toArray() as Vec3, max: box.max.toArray() as Vec3 };
}

export interface Normalized {
  /** The scaled outer group: its box is the item's W x H x D, centred on x/z, standing on y = 0 (metres). */
  group: Group;
  /** The oriented box before normalisation (metres), as of the last `renormalize`. */
  box: Box3Like;
  readonly parts: { orient: Group; shift: Group };
}

/**
 * Steps 4-5, used identically by the import preview and the placement renderer: outer(scale) <- translate <-
 * orientation <- scene. `root` is re-parented into the new group (it has one parent at a time).
 */
export function buildNormalized(root: Group, q: Quat, dims: DimsCm): Normalized {
  const orient = new Group();
  orient.add(root);
  const shift = new Group();
  shift.add(orient);
  const group = new Group();
  group.add(shift);
  const normalized: Normalized = { group, box: { min: [0, 0, 0], max: [0, 0, 0] }, parts: { orient, shift } };
  renormalize(normalized, root, q, dims);
  return normalized;
}

/** Re-applies orientation and dimensions to a group made by `buildNormalized` (the preview does this on every edit). */
export function renormalize(n: Normalized, root: Group, q: Quat, dims: DimsCm): void {
  const box = orientedBox(root, q);
  const { translate, scale } = normalizationTransform(box, dims);
  n.parts.orient.quaternion.set(q[0], q[1], q[2], q[3]);
  n.parts.shift.position.set(...translate);
  n.group.scale.set(...scale);
  n.group.updateMatrixWorld(true);
  n.box = box;
}
