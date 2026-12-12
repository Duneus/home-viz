import { notImplemented } from '@hvm/domain';

export interface GltfJsonCheck {
  ok: boolean;
  reason?: 'not-gltf2' | 'external-refs' | 'unsupported-extension';
  extension?: string;
  json?: unknown;
}

/** GLB header + JSON chunk. null => not a valid GLB. */
export const readGlbJson: (bytes: Uint8Array) => unknown | null = () => notImplemented('readGlbJson', 'WP-02');

/**
 * asset.version '2.0'; every buffers[].uri / images[].uri is a data: URI (or absent in GLB);
 * extensionsRequired is a subset of SUPPORTED_REQUIRED_EXTENSIONS; KHR_texture_basisu => unsupported-extension.
 */
export const checkGltfJson: (json: unknown) => GltfJsonCheck = () => notImplemented('checkGltfJson', 'WP-02');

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
