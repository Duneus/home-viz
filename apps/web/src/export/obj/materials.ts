import type { Material, MeshStandardMaterial, Texture } from 'three';
import { sanitizeName, UniqueNames } from './names';

/** A texture image that goes into the zip next to the OBJ. */
export interface TextureFile {
  fileName: string;
  data: Uint8Array;
}

/** Rounded to `decimals`, shortest form, never "-0" or an exponent. */
export function fmt(n: number, decimals = 5): string {
  const scale = 10 ** decimals;
  const r = Math.round(n * scale) / scale;
  return r === 0 ? '0' : r.toFixed(decimals).replace(/\.?0+$/, '');
}

/** What the exporter reads off a three material. Anything that is not a standard material gets matte grey defaults. */
interface Surface {
  /** Linear RGB, 0..1: three's working space, exactly what Blender's importer takes as the base colour. */
  rgb: readonly [number, number, number];
  emissive: readonly [number, number, number];
  opacity: number;
  roughness: number;
  metalness: number;
  map: Texture | null;
}

function surfaceOf(material: Material): Surface {
  const m = material as Partial<MeshStandardMaterial>;
  const color = m.color;
  const emissive = m.emissive;
  return {
    rgb: color ? [color.r, color.g, color.b] : [0.8, 0.8, 0.8],
    emissive: emissive
      ? [
          emissive.r * (m.emissiveIntensity ?? 1),
          emissive.g * (m.emissiveIntensity ?? 1),
          emissive.b * (m.emissiveIntensity ?? 1),
        ]
      : [0, 0, 0],
    opacity: material.transparent || material.opacity < 1 ? material.opacity : 1,
    roughness: m.roughness ?? 0.9,
    metalness: m.metalness ?? 0,
    map: m.map ?? null,
  };
}

const sRgbHex = (rgb: readonly [number, number, number]): string =>
  [...rgb]
    .map((c) => {
      // the sRGB transfer function (three's `Color.getHexString(SRGBColorSpace)` without building a Color)
      const v = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')
    .toUpperCase();

interface Entry {
  name: string;
  surface: Surface;
  textureFile: string | null;
}

/**
 * Collects the materials of an export under unique, sanitised names and writes the MTL.
 *
 * Colour space: three keeps colours as linear RGB in memory. `Kd` gets those linear values, which is what Blender's OBJ
 * importer expects (it feeds `Kd` straight into the scene-linear base colour, and Blender's own exporter writes linear
 * values). Viewers that read `Kd` as display (sRGB) values show the colours a little darker. Materials without a name of
 * their own are called after the sRGB hex of the colour ("Color_C8B4A0"), so the intended colour is readable either way.
 */
export class MaterialRegistry {
  private readonly names = new UniqueNames();
  private readonly byKey = new Map<string, Entry>();

  /** `textures` maps the textures materials refer to onto the image files written to the zip; others are dropped. */
  constructor(private readonly textures: ReadonlyMap<Texture, TextureFile> = new Map()) {}

  /** The MTL name of `material`; the same look under the same source name is one MTL entry. */
  nameOf(material: Material): string {
    const surface = surfaceOf(material);
    const textureFile = surface.map ? (this.textures.get(surface.map)?.fileName ?? null) : null;
    const key = [
      material.name,
      ...surface.rgb.map((c) => c.toFixed(4)),
      ...surface.emissive.map((c) => c.toFixed(4)),
      surface.opacity.toFixed(3),
      surface.roughness.toFixed(3),
      surface.metalness.toFixed(3),
      textureFile ?? '',
    ].join('|');
    const known = this.byKey.get(key);
    if (known) return known.name;
    const fallback = textureFile ? 'Textured' : `Color_${sRgbHex(surface.rgb)}`;
    const entry: Entry = { name: this.names.claim(sanitizeName(material.name, fallback)), surface, textureFile };
    this.byKey.set(key, entry);
    return entry.name;
  }

  /** Whether the UVs of meshes with `material` are written (only textured materials need them). */
  textureOf(material: Material): Texture | null {
    const map = surfaceOf(material).map;
    return map && this.textures.has(map) ? map : null;
  }

  /** The texture files the written materials refer to (and only those). */
  usedTextureFiles(): TextureFile[] {
    const used = new Set([...this.byKey.values()].map((e) => e.textureFile));
    return [...this.textures.values()].filter((f) => used.has(f.fileName));
  }

  get count(): number {
    return this.byKey.size;
  }

  /** The `.mtl` text. `Ns` follows Blender's exporter/importer pair: roughness = 1 - sqrt(Ns / 1000). */
  mtl(header: readonly string[]): string {
    const lines = header.map((h) => `# ${h}`);
    for (const { name, surface: s, textureFile } of this.byKey.values()) {
      const [r, g, b] = textureFile ? ([1, 1, 1] as const) : s.rgb;
      const ns = (1 - Math.min(1, Math.max(0, s.roughness))) ** 2 * 1000;
      lines.push(
        '',
        `newmtl ${name}`,
        'Ka 0 0 0',
        `Kd ${fmt(r, 6)} ${fmt(g, 6)} ${fmt(b, 6)}`,
        'Ks 0.5 0.5 0.5',
        `Ke ${s.emissive.map((c) => fmt(c, 6)).join(' ')}`,
        `Ns ${fmt(ns, 3)}`,
        `d ${fmt(s.opacity, 4)}`,
        'illum 2',
        `Pr ${fmt(s.roughness, 4)}`,
        `Pm ${fmt(s.metalness, 4)}`,
      );
      if (textureFile) lines.push(`map_Kd ${textureFile}`);
    }
    return `${lines.join('\n')}\n`;
  }
}
