import type { FloatField, Mask } from '../types';

/** Stand-in for "no such pixel anywhere": squared distances are clamped here so everything stays finite. */
const FAR_SQ = 1e12;
const NO_PIXEL = 1_000_000_000;

/**
 * Exact Euclidean distance transform (Felzenszwalb-Huttenlocher): for every pixel, the distance to the nearest pixel
 * whose value is NOT `of` (0 for pixels that are not `of`). The image border is not a source: pixels outside the image
 * are treated as equal to `of`, so a wall that is cut by the ROI keeps its thickness at the cut.
 */
export function edt(mask: Mask, of: 0 | 1): FloatField {
  const { width: w, height: h, data } = mask;
  const g = new Float32Array(w * h);

  // Pass 1: exact squared 1-D distance along each row.
  const near = new Int32Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -NO_PIXEL;
    for (let x = 0; x < w; x++) {
      if (data[row + x] !== of) last = x;
      near[x] = x - last;
    }
    last = NO_PIXEL;
    for (let x = w - 1; x >= 0; x--) {
      if (data[row + x] !== of) last = x;
      const d = Math.min(near[x] as number, last - x);
      g[row + x] = d >= w + h ? FAR_SQ : d * d;
    }
  }

  // Pass 2: lower envelope of parabolas down every column.
  const v = new Int32Array(h);
  const z = new Float64Array(h + 1);
  const col = new Float32Array(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) col[y] = g[y * w + x] as number;
    let k = 0;
    v[0] = 0;
    z[0] = Number.NEGATIVE_INFINITY;
    z[1] = Number.POSITIVE_INFINITY;
    for (let q = 1; q < h; q++) {
      const fq = (col[q] as number) + q * q;
      let s = 0;
      for (;;) {
        const p = v[k] as number;
        s = (fq - ((col[p] as number) + p * p)) / (2 * q - 2 * p);
        if (s <= (z[k] as number)) k--;
        else break;
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Number.POSITIVE_INFINITY;
    }
    k = 0;
    for (let y = 0; y < h; y++) {
      while ((z[k + 1] as number) < y) k++;
      const p = v[k] as number;
      g[y * w + x] = (y - p) * (y - p) + (col[p] as number);
    }
  }

  for (let i = 0; i < g.length; i++) g[i] = Math.sqrt(Math.min(g[i] as number, FAR_SQ));
  return { width: w, height: h, data: g };
}
