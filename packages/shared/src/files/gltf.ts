export interface GltfJsonCheck {
  ok: boolean;
  reason?: 'not-gltf2' | 'external-refs' | 'unsupported-extension';
  extension?: string;
  json?: unknown;
}

/**
 * Any other required extension (incl. KHR_texture_basisu) is rejected by name. Optional (extensionsUsed-only)
 * extensions are always fine: three ignores unknown ones.
 */
export const SUPPORTED_REQUIRED_EXTENSIONS: readonly string[] = [
  'KHR_draco_mesh_compression',
  'EXT_meshopt_compression',
  'KHR_mesh_quantization',
  'KHR_texture_transform',
  'KHR_materials_unlit',
];

// Pure packages compile without DOM or Node typings; TextDecoder exists in every target runtime.
declare const TextDecoder: new (label?: string) => { decode(input: Uint8Array): string };

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'

/** GLB header + JSON chunk. null => not a valid GLB. */
export function readGlbJson(bytes: Uint8Array): unknown | null {
  if (bytes.length < 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2) return null;
  if (view.getUint32(8, true) < 20) return null;
  const chunkLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON || 20 + chunkLength > bytes.length) return null;
  try {
    return JSON.parse(new TextDecoder('utf-8').decode(bytes.subarray(20, 20 + chunkLength)));
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasExternalUri(list: unknown): boolean {
  if (!Array.isArray(list)) return false;
  return list.some((entry) => {
    if (!isRecord(entry) || entry.uri === undefined) return false;
    return typeof entry.uri !== 'string' || !entry.uri.startsWith('data:');
  });
}

/**
 * asset.version '2.0'; every buffers[].uri / images[].uri is a data: URI (or absent in GLB);
 * extensionsRequired is a subset of SUPPORTED_REQUIRED_EXTENSIONS; KHR_texture_basisu => unsupported-extension.
 */
export function checkGltfJson(json: unknown): GltfJsonCheck {
  if (!isRecord(json) || !isRecord(json.asset) || json.asset.version !== '2.0') {
    return { ok: false, reason: 'not-gltf2' };
  }
  const required = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  for (const extension of required) {
    if (typeof extension !== 'string' || !SUPPORTED_REQUIRED_EXTENSIONS.includes(extension)) {
      return { ok: false, reason: 'unsupported-extension', extension: String(extension) };
    }
  }
  if (hasExternalUri(json.buffers) || hasExternalUri(json.images)) return { ok: false, reason: 'external-refs' };
  return { ok: true, json };
}
