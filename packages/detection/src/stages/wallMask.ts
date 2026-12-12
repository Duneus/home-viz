import { components, openDisk } from '../morph';
import type { Mask } from '../types';

const count = (m: Mask): number => {
  let n = 0;
  for (let i = 0; i < m.data.length; i++) n += m.data[i] as number;
  return n;
};

/**
 * Filled-wall mask (§4.2):
 *  1. opening with a disk of diameter = min thickness removes thinner strokes (text, dimension lines, furniture
 *     outlines, door arcs);
 *  2. white top-hat: subtract opening(mask, disk of diameter 1.5 x max thickness), which removes shaded or tiled
 *     regions and neighbouring blocks but keeps walls that touch them (a wall is never thick enough to contain such
 *     a disk, so only the big region is subtracted; whole components are never dropped by size);
 *  3. a final opening at the min thickness sweeps up the slivers left at the rounded corners of the removed region.
 * `overThickRemovedFraction` is the share of the (opened) mask taken away by the top-hat.
 */
export function buildWallMask(
  m: Mask,
  cmPerWorkPx: number,
  t: { minCm: number; maxCm: number },
): { mask: Mask; overThickRemovedFraction: number } {
  // A band of W px survives an opening of radius r iff W > 2r - 1 (its centre pixel reads (W + 1) / 2). With r =
  // minPx / 2 + 0.5 a stroke must be strictly wider than the minimum thickness: a 3 px line at a 3.3 px minimum, which
  // anti-aliasing and resampling make out of a 2 px pen, no longer passes for a wall.
  const rMin = t.minCm / cmPerWorkPx / 2 + 0.5;
  const rMax = Math.max((0.75 * t.maxCm) / cmPerWorkPx, rMin * 1.5);
  const opened = openDisk(m, rMin);
  const big = openDisk(opened, rMax);
  const hat = new Uint8Array(opened.data.length);
  for (let i = 0; i < hat.length; i++) hat[i] = opened.data[i] === 1 && big.data[i] === 0 ? 1 : 0;
  const mask = openDisk({ width: m.width, height: m.height, data: hat }, rMin);
  dropCornerSlivers(mask, big, 0.75 * rMax * 2);
  const total = count(opened);
  return { mask, overThickRemovedFraction: total > 0 ? count(big) / total : 0 };
}

/**
 * The top-hat leaves a curvilinear triangle at every convex corner of a removed region (the disk union is round, the
 * region is not). Small components that touch the removed region are such leftovers; walls attached to the region
 * are bigger or are part of a component that reaches further than `maxBox` px.
 */
function dropCornerSlivers(mask: Mask, removed: Mask, maxBox: number): void {
  const { width: w, height: h } = mask;
  const { labels, count, bbox } = components(mask);
  const touches = new Uint8Array(count);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = labels[y * w + x] as number;
      if (l < 0 || touches[l]) continue;
      for (let dy = -1; dy <= 1 && !touches[l]; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && removed.data[ny * w + nx] === 1) {
            touches[l] = 1;
            break;
          }
        }
      }
    }
  }
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i] as number;
    if (l < 0 || !touches[l]) continue;
    const b = bbox[l] as { width: number; height: number };
    if (b.width < maxBox && b.height < maxBox) mask.data[i] = 0;
  }
}
