import { openDisk } from '../morph';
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
  const rMin = t.minCm / cmPerWorkPx / 2;
  const rMax = Math.max((0.75 * t.maxCm) / cmPerWorkPx, rMin * 1.5);
  const opened = openDisk(m, rMin);
  const big = openDisk(opened, rMax);
  const hat = new Uint8Array(opened.data.length);
  for (let i = 0; i < hat.length; i++) hat[i] = opened.data[i] === 1 && big.data[i] === 0 ? 1 : 0;
  const mask = openDisk({ width: m.width, height: m.height, data: hat }, rMin);
  const total = count(opened);
  return { mask, overThickRemovedFraction: total > 0 ? count(big) / total : 0 };
}
