import { closeDisk } from '../morph';
import type { Mask } from '../types';

/**
 * R-68: walls drawn as double lines (with or without hatch strokes between them). Pairs long, thin, parallel lines
 * 5-50 cm apart and fills the band between them, whatever is drawn inside it, so the result can continue through the
 * filled-wall stages.
 *
 * Gaps between ink pixels of at most `maxCm` along a row (columns) are filled, which bridges the space between the two
 * lines of a vertical (horizontal) wall; only filled runs that stay at least `minRunCm` long along the wall survive
 * (door arcs, furniture, glyphs and single crossings make short runs). Bands are paired along the image axes: the plan
 * is expected to be upright within a few degrees, which the pipeline's dominant orientation reports.
 */
export const BAND_MIN_RUN_CM = 100;

/** Fills runs of background no longer than `maxGap` that sit between two ink pixels, along rows or columns. */
function fillGaps(m: Mask, maxGap: number, alongRows: boolean): Uint8Array {
  const { width: w, height: h, data } = m;
  const out = data.slice();
  const outer = alongRows ? h : w;
  const inner = alongRows ? w : h;
  for (let o = 0; o < outer; o++) {
    let last = -1;
    for (let k = 0; k < inner; k++) {
      const i = alongRows ? o * w + k : k * w + o;
      if (data[i] !== 1) continue;
      if (last >= 0 && k - last > 1 && k - last - 1 <= maxGap) {
        for (let j = last + 1; j < k; j++) out[alongRows ? o * w + j : j * w + o] = 1;
      }
      last = k;
    }
  }
  return out;
}

/** Keeps only the runs of ones that are at least `minRun` long along rows or columns. */
function keepLongRuns(a: Uint8Array, w: number, h: number, minRun: number, alongRows: boolean): Uint8Array {
  const out = new Uint8Array(a.length);
  const outer = alongRows ? h : w;
  const inner = alongRows ? w : h;
  for (let o = 0; o < outer; o++) {
    let start = -1;
    for (let k = 0; k <= inner; k++) {
      const on = k < inner && a[alongRows ? o * w + k : k * w + o] === 1;
      if (on && start < 0) start = k;
      if (!on && start >= 0) {
        if (k - start >= minRun) for (let j = start; j < k; j++) out[alongRows ? o * w + j : j * w + o] = 1;
        start = -1;
      }
    }
  }
  return out;
}

export function pairBands(ink: Mask, cmPerWorkPx: number, t: { minCm: number; maxCm: number }): Mask {
  const { width: w, height: h } = ink;
  const maxGap = Math.round(t.maxCm / cmPerWorkPx);
  const minRun = Math.round(BAND_MIN_RUN_CM / cmPerWorkPx);
  // vertical walls: the gap between their two lines is crossed along rows; the band runs along columns
  const vertical = keepLongRuns(fillGaps(ink, maxGap, true), w, h, minRun, false);
  const horizontal = keepLongRuns(fillGaps(ink, maxGap, false), w, h, minRun, true);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = vertical[i] === 1 || horizontal[i] === 1 ? 1 : 0;
  // The corner square of an L (and the end of a stub inside its host) belongs to neither band: the horizontal band
  // needs both of its lines, which only start after the corner. A closing a little under the thickest wall joins the
  // bands there (its reach, 2/3 of the maximum, still keeps a dimension line 50 cm off the wall apart).
  return closeDisk({ width: w, height: h, data: out }, maxGap / 3);
}
