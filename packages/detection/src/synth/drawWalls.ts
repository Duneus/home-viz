import type { Vec2 } from '@hvm/domain';
import type { Mask, RgbaImage } from '../types';
import { createMask, erodeMask, fillPolygonMask, type Rgb3 } from './raster';
import type { WallSolid } from './solids';

export type WallStyle =
  | { kind: 'filled'; dark: Rgb3 }
  | { kind: 'light-fill'; dark: Rgb3; light: Rgb3 }
  | { kind: 'hatched-fine'; dark: Rgb3; pitchPx: number; outlinePx: number }
  | { kind: 'hatched-coarse'; dark: Rgb3; pitchPx: number; outlinePx: number }
  | { kind: 'outlined'; dark: Rgb3; outlinePx: number };

/**
 * Rasterizes the wall solids with openings cut out, in the given style. Returns the wall-band mask (before styling)
 * for tests.
 *
 * - filled: solid fill; light-fill: interior partitions in a lighter tone;
 * - hatched-fine / hatched-coarse: outline plus diagonal hatch of the given pitch;
 * - outlined: double line only (the outline of the band).
 */
export function drawWalls(
  img: RgbaImage,
  solids: readonly WallSolid[],
  gaps: readonly Vec2[][],
  s: number,
  style: WallStyle,
): Mask {
  const { width: w, height: h } = img;
  const all = createMask(w, h);
  const dark = createMask(w, h);
  const px = (poly: readonly Vec2[]): Vec2[] => poly.map((p) => ({ x: p.x / s, y: p.y / s }));
  for (const sol of solids) {
    fillPolygonMask(all, px(sol.poly), 1);
    if (!sol.light || style.kind !== 'light-fill') fillPolygonMask(dark, px(sol.poly), 1);
  }
  for (const g of gaps) {
    fillPolygonMask(all, px(g), 0);
    fillPolygonMask(dark, px(g), 0);
  }

  const put = (i: number, c: Rgb3): void => {
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
  };
  if (style.kind === 'filled' || style.kind === 'light-fill') {
    const light = style.kind === 'light-fill' ? style.light : style.dark;
    for (let i = 0; i < all.data.length; i++) if (all.data[i]) put(i, dark.data[i] ? style.dark : light);
    return all;
  }
  const inner = erodeMask(all, style.outlinePx);
  const hatch = style.kind === 'hatched-fine' || style.kind === 'hatched-coarse';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!all.data[i]) continue;
      const edge = !inner.data[i];
      const onHatch = hatch && (((x - y) % style.pitchPx) + style.pitchPx) % style.pitchPx === 0;
      if (edge || onHatch) put(i, style.dark);
    }
  }
  return all;
}
