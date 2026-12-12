import type { GrayImage, Mask } from '../types';

const BAND = 3; // px around the wall-mask boundary where gradients are collected
const BIN_DEG = 0.5;
const BINS = 180; // [-45, 45)

/** 5 x 5 box sum of the gray image (Uint16: at most 25 * 255). Border pixels average over what exists, scaled to 25. */
function boxSum5(gray: GrayImage): Uint16Array {
  const { width: w, height: h, data } = gray;
  const horiz = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let k = Math.max(0, x - 2); k <= Math.min(w - 1, x + 2); k++) {
        s += data[row + k] as number;
        n++;
      }
      horiz[row + x] = Math.round((s * 5) / n);
    }
  }
  const out = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let k = Math.max(0, y - 2); k <= Math.min(h - 1, y + 2); k++) {
        s += horiz[k * w + x] as number;
        n++;
      }
      out[y * w + x] = Math.round((s * 5) / n);
    }
  }
  return out;
}

/**
 * Dominant wall direction theta0 in degrees [0, 90), measured like atan2(dy, dx) in raster coordinates (y down),
 * modulo 90. Histogram of gray-level gradient orientations (5 x 5 box smoothed, so anti-aliased and blurred edges
 * give sub-pixel angles) collected in a thin band around the wall-mask boundary, folded mod 90 and weighted by
 * magnitude. The peak is refined by the weighted mean of the angles around it, so a few 45 degree walls cannot pull
 * it away (a circular mean over 4 x angle would). Hard 1-bit edges carry no sub-pixel angle; the pipeline refines
 * theta0 from the long skeleton pieces (`refineOrientation`).
 */
export function dominantOrientation(gray: GrayImage, mask: Mask): number {
  const { width: w, height: h, data } = mask;
  if (gray.width !== w || gray.height !== h) return 0;
  const band = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = data[i] as number;
      if (!((x + 1 < w && data[i + 1] !== v) || (y + 1 < h && data[i + w] !== v))) continue;
      for (let yy = Math.max(0, y - BAND); yy <= Math.min(h - 1, y + BAND + 1); yy++) {
        band.fill(1, yy * w + Math.max(0, x - BAND), yy * w + Math.min(w, x + BAND + 2));
      }
    }
  }
  const b = boxSum5(gray);
  const hist = new Float64Array(BINS);
  const angleSum = new Float64Array(BINS);
  let total = 0;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (!band[i]) continue;
      const gx = (b[i + 2] as number) - (b[i - 2] as number);
      const gy = (b[i + 2 * w] as number) - (b[i - 2 * w] as number);
      const mag = Math.hypot(gx, gy);
      if (mag < 8) continue;
      const deg = (Math.atan2(gy, gx) * 180) / Math.PI;
      const folded = ((deg + 45) % 90) + (deg + 45 < 0 ? 90 : 0) - 45;
      const bin = Math.min(BINS - 1, Math.floor((folded + 45) / BIN_DEG));
      hist[bin] = (hist[bin] as number) + mag;
      angleSum[bin] = (angleSum[bin] as number) + mag * folded;
      total += mag;
    }
  }
  if (total === 0) return 0;

  let peak = 0;
  let peakVal = -1;
  for (let k = 0; k < BINS; k++) {
    let s = 0;
    for (let j = -2; j <= 2; j++) s += (3 - Math.abs(j)) * (hist[(k + j + BINS) % BINS] as number);
    if (s > peakVal) {
      peakVal = s;
      peak = k;
    }
  }
  let num = 0;
  let den = 0;
  for (let k = -4; k <= 4; k++) {
    const i = (peak + k + BINS) % BINS;
    num += angleSum[i] as number;
    den += hist[i] as number;
  }
  const deg = den > 0 ? num / den : peak * BIN_DEG - 45 + BIN_DEG / 2;
  return ((deg % 90) + 90) % 90;
}
