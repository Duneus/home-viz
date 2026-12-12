import { components } from '../morph';
import type { Mask } from '../types';

/**
 * §4.1 5. Drops components smaller than (3 cm)^2 and components whose bbox is under 2 x min thickness on both axes
 * (text glyphs, ticks, dots).
 */
export function despeckle(m: Mask, cmPerWorkPx: number, minThicknessCm: number): Mask {
  const { labels, count, bbox, area } = components(m);
  const minArea = (3 / cmPerWorkPx) ** 2;
  const minBox = (2 * minThicknessCm) / cmPerWorkPx;
  const keep = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    const b = bbox[k] as { width: number; height: number };
    keep[k] = (area[k] as number) >= minArea && (b.width >= minBox || b.height >= minBox) ? 1 : 0;
  }
  const out = new Uint8Array(m.data.length);
  for (let i = 0; i < out.length; i++) {
    const l = labels[i] as number;
    out[i] = l >= 0 && keep[l] === 1 ? 1 : 0;
  }
  return { width: m.width, height: m.height, data: out };
}
