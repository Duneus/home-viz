import type { GrayImage, Mask } from '../types';

const HALF = 3; // box-gradient half window (7 x 7): smooth enough to resolve a 3 degree skew on a staircase edge
const BIN_DEG = 0.5;
const BINS = 180; // [-45, 45)

/**
 * Dominant wall direction theta0 in degrees [0, 90), measured like atan2(dy, dx) in raster coordinates (y down),
 * modulo 90. Histogram of box-gradient orientations along the wall-mask boundary, folded mod 90 and weighted by
 * magnitude; the peak is refined by a weighted mean around it, so a few 45 degree walls cannot pull it away
 * (a circular mean over 4 x angle would). `gray` is part of the contract (A§5.3) but the mask boundary alone is
 * used: it is the wall edge that matters, not the ink inside it.
 */
export function dominantOrientation(_gray: GrayImage, mask: Mask): number {
  const { width: w, height: h, data } = mask;
  const hist = new Float64Array(BINS);
  let total = 0;
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : (data[y * w + x] as number));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = data[i] as number;
      const edge = (x + 1 < w && data[i + 1] !== v) || (y + 1 < h && data[i + w] !== v);
      if (!edge) continue;
      let gx = 0;
      let gy = 0;
      for (let d = -HALF; d <= HALF; d++) {
        for (let k = 1; k <= HALF; k++) {
          gx += at(x + k, y + d) - at(x - k, y + d);
          gy += at(x + d, y + k) - at(x + d, y - k);
        }
      }
      const mag = Math.hypot(gx, gy);
      if (mag === 0) continue;
      const deg = (Math.atan2(gy, gx) * 180) / Math.PI;
      const folded = (((((deg + 45) % 90) + 90) % 90) - 45) as number;
      const bin = Math.min(BINS - 1, Math.floor((folded + 45) / BIN_DEG));
      hist[bin] = (hist[bin] as number) + mag;
      total += mag;
    }
  }
  if (total === 0) return 0;

  const smooth = new Float64Array(BINS);
  const kernel = [1, 2, 3, 2, 1];
  for (let b = 0; b < BINS; b++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) s += (kernel[k + 2] as number) * (hist[(b + k + BINS) % BINS] as number);
    smooth[b] = s;
  }
  let peak = 0;
  for (let b = 1; b < BINS; b++) if ((smooth[b] as number) > (smooth[peak] as number)) peak = b;

  let num = 0;
  let den = 0;
  for (let k = -4; k <= 4; k++) {
    const wgt = hist[(peak + k + BINS) % BINS] as number;
    num += wgt * k;
    den += wgt;
  }
  const centre = peak + (den > 0 ? num / den : 0) + 0.5;
  const deg = centre * BIN_DEG - 45;
  return ((deg % 90) + 90) % 90;
}
