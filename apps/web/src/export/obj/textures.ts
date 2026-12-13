import type { Material, MeshStandardMaterial, Texture } from 'three';
import type { ModelTemplate } from '../../view3d/models/template';
import type { TextureFile } from './materials';

/** GLB textures are shrunk to this many pixels on the longest side (a zip of a dozen 4k textures is not a floor plan). */
const MAX_TEXTURE_SIDE = 2048;

interface Size {
  width: number;
  height: number;
}

const sizeOf = (image: unknown): Size | null => {
  const i = image as { width?: number; height?: number; videoWidth?: number } | null;
  const width = i?.width ?? i?.videoWidth ?? 0;
  const height = i?.height ?? 0;
  return width > 0 && height > 0 ? { width, height } : null;
};

/** Encodes `image` as PNG, at most `maxSide` px wide or high; `flipY` turns it upside down while drawing. */
export async function encodePng(image: CanvasImageSource, maxSide: number, flipY = false): Promise<Uint8Array | null> {
  const size = sizeOf(image);
  if (!size) return null;
  const scale = Math.min(1, maxSide / Math.max(size.width, size.height));
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (flipY) {
    ctx.translate(0, height);
    ctx.scale(1, -1);
  }
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

/** The base-colour textures of the models in use. Textures that cannot be drawn are left out: the material keeps its colour. */
export async function encodeModelTextures(
  templates: Iterable<ModelTemplate>,
  baseName: string,
): Promise<Map<Texture, TextureFile>> {
  const files = new Map<Texture, TextureFile>();
  const maps = new Set<Texture>();
  for (const template of templates) {
    for (const part of template.parts) {
      const map = (part.material as Material & Partial<MeshStandardMaterial>).map;
      if (map) maps.add(map);
    }
  }
  for (const map of maps) {
    try {
      const data = await encodePng(map.image as CanvasImageSource, MAX_TEXTURE_SIDE);
      if (data) files.set(map, { fileName: `${baseName}-texture-${files.size + 1}.png`, data });
    } catch {
      // an image the browser cannot read back: the model shows its plain colour
    }
  }
  return files;
}
