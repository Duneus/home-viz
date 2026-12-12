import type { Rgb } from '@hvm/domain';
import type { RasterHandle } from '../store/store';

/** The eyedropper takes at most this many samples (a plan has one or two wall tones). */
export const MAX_COLOR_SAMPLES = 6;
/** A new sample this close (RGB distance) to a taken one adds nothing. */
const SAME_COLOUR = 8;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** Per-channel median of RGBA pixels (3 x 3 around the click): robust against an anti-aliased wall edge. */
export function medianColor(rgba: ArrayLike<number>): Rgb {
  const channel = (c: number): number => {
    const values: number[] = [];
    for (let i = c; i < rgba.length; i += 4) values.push(rgba[i] as number);
    return median(values);
  };
  return [channel(0), channel(1), channel(2)];
}

export function addsNewColor(samples: readonly Rgb[], c: Rgb): boolean {
  return !samples.some((s) => Math.hypot(s[0] - c[0], s[1] - c[1], s[2] - c[2]) < SAME_COLOUR);
}

function locate(raster: RasterHandle, x: number, y: number): { bitmap: ImageBitmap; sx: number; sy: number } | null {
  if (raster.full.kind === 'single') return { bitmap: raster.full.bitmap, sx: x, sy: y };
  const { tileSize, tiles } = raster.full;
  const col = Math.floor(x / tileSize);
  const row = Math.floor(y / tileSize);
  const tile = tiles.find((t) => t.col === col && t.row === row);
  return tile ? { bitmap: tile.bitmap, sx: x - col * tileSize, sy: y - row * tileSize } : null;
}

/**
 * The wall colour at raster px (x, y), read from the full-resolution bitmap on the main thread through a tiny
 * OffscreenCanvas (A§7.10, cheap). Null outside the plan or when no canvas is available.
 */
export function sampleRasterColor(raster: RasterHandle, x: number, y: number): Rgb | null {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= raster.widthPx || py >= raster.heightPx) return null;
  const at = locate(raster, px, py);
  if (!at || typeof OffscreenCanvas === 'undefined') return null;
  const w = Math.min(3, at.bitmap.width);
  const h = Math.min(3, at.bitmap.height);
  const x0 = Math.min(Math.max(0, at.sx - 1), at.bitmap.width - w);
  const y0 = Math.min(Math.max(0, at.sy - 1), at.bitmap.height - h);
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(at.bitmap, x0, y0, w, h, 0, 0, w, h);
  return medianColor(ctx.getImageData(0, 0, w, h).data);
}
