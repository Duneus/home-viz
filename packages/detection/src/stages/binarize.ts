import type { DetectionParams } from '@hvm/domain';
import { rgbToLab } from '../image/color';
import { toGray } from '../image/gray';
import type { GrayImage, Mask, RgbaImage } from '../types';

/** Otsu's between-class variance share above which the histogram counts as strongly bimodal (uniform = 0.75). */
export const BIMODAL_ETA = 0.8;
/** Sauvola's k and dynamic range R (§4.1 3). */
const SAUVOLA_K = 0.2;
const SAUVOLA_R = 128;
const BLOCK = 4;
/** Pure dark pixels are ink whatever the neighbourhood says (Sauvola alone drops big flat black areas). */
const SURE_INK_CAP = 96;
/** deltaE tolerance with colour samples: BASE + STEP * sensitivity. */
const COLOR_TOLERANCE_BASE = 15;
const COLOR_TOLERANCE_STEP = 4;
/** Sensitivity moves the grayscale threshold by 5 % per step (so +-10 % at +-2). */
const SENSITIVITY_STEP = 0.05;

export interface OtsuResult {
  /** pixels with gray <= threshold are ink */
  threshold: number;
  /** between-class variance / total variance, in [0, 1] */
  bimodality: number;
}

export function otsu(gray: GrayImage): OtsuResult {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.data.length; i++) {
    const v = gray.data[i] as number;
    hist[v] = (hist[v] as number) + 1;
  }
  const total = gray.data.length;
  if (total === 0) return { threshold: 127, bimodality: 0 };
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * (hist[i] as number);
  const mean = sumAll / total;
  let totalVar = 0;
  for (let i = 0; i < 256; i++) totalVar += (hist[i] as number) * (i - mean) ** 2;
  totalVar /= total;
  let w0 = 0;
  let sum0 = 0;
  let best = -1;
  let bestLo = 127;
  let bestHi = 127;
  for (let t = 0; t < 255; t++) {
    w0 += hist[t] as number;
    sum0 += t * (hist[t] as number);
    const w1 = total - w0;
    if (w0 === 0 || w1 === 0) continue;
    const m0 = sum0 / w0;
    const m1 = (sumAll - sum0) / w1;
    const between = (w0 / total) * (w1 / total) * (m0 - m1) ** 2;
    if (between > best + 1e-9) {
      best = between;
      bestLo = t;
      bestHi = t;
    } else if (between >= best - 1e-9) bestHi = t;
  }
  if (best < 0 || totalVar <= 0) return { threshold: 127, bimodality: 0 };
  return { threshold: Math.floor((bestLo + bestHi) / 2), bimodality: Math.min(1, best / totalVar) };
}

/** Local Sauvola threshold per BLOCK x BLOCK cell from box-filtered block statistics. */
function sauvolaThresholds(gray: GrayImage, windowPx: number): { t: Float32Array; bw: number } {
  const { width: w, height: h, data } = gray;
  const bw = Math.ceil(w / BLOCK);
  const bh = Math.ceil(h / BLOCK);
  const s1 = new Float64Array(bw * bh);
  const s2 = new Float64Array(bw * bh);
  const cnt = new Float64Array(bw * bh);
  for (let y = 0; y < h; y++) {
    const by = (y / BLOCK) | 0;
    for (let x = 0; x < w; x++) {
      const b = by * bw + ((x / BLOCK) | 0);
      const v = data[y * w + x] as number;
      s1[b] = (s1[b] as number) + v;
      s2[b] = (s2[b] as number) + v * v;
      cnt[b] = (cnt[b] as number) + 1;
    }
  }
  const iw = bw + 1;
  const integral = (src: Float64Array): Float64Array => {
    const out = new Float64Array(iw * (bh + 1));
    for (let y = 0; y < bh; y++) {
      let row = 0;
      for (let x = 0; x < bw; x++) {
        row += src[y * bw + x] as number;
        out[(y + 1) * iw + x + 1] = (out[y * iw + x + 1] as number) + row;
      }
    }
    return out;
  };
  const i1 = integral(s1);
  const i2 = integral(s2);
  const ic = integral(cnt);
  const hb = Math.max(1, Math.round(windowPx / 2 / BLOCK));
  const t = new Float32Array(bw * bh);
  const box = (a: Float64Array, x0: number, y0: number, x1: number, y1: number): number =>
    (a[y1 * iw + x1] as number) -
    (a[y0 * iw + x1] as number) -
    (a[y1 * iw + x0] as number) +
    (a[y0 * iw + x0] as number);
  for (let by = 0; by < bh; by++) {
    const y0 = Math.max(0, by - hb);
    const y1 = Math.min(bh, by + hb + 1);
    for (let bx = 0; bx < bw; bx++) {
      const x0 = Math.max(0, bx - hb);
      const x1 = Math.min(bw, bx + hb + 1);
      const n = box(ic, x0, y0, x1, y1);
      const m = box(i1, x0, y0, x1, y1) / n;
      const variance = Math.max(0, box(i2, x0, y0, x1, y1) / n - m * m);
      t[by * bw + bx] = m * (1 + SAUVOLA_K * (Math.sqrt(variance) / SAUVOLA_R - 1));
    }
  }
  return { t, bw };
}

/**
 * §4.1 2-3. With colour samples: ink = within a CIE76 tolerance of any sample (alpha flattened onto white).
 * Otherwise grayscale: strongly bimodal histograms use the global Otsu threshold, everything else Sauvola with a
 * window of `o.windowPx` (default 83 px, about 125 cm at 1.5 cm/px). Sensitivity shifts the threshold by 5 % per step.
 * `bimodality` is Otsu's between-class variance share (1 for the colour path, where it does not apply).
 */
export function binarize(
  img: RgbaImage,
  p: Pick<DetectionParams, 'colorSamples' | 'sensitivity'>,
  o: { windowPx?: number } = {},
): { mask: Mask; method: 'otsu' | 'sauvola' | 'color'; bimodality: number } {
  const { width: w, height: h } = img;
  const out = new Uint8Array(w * h);
  if (p.colorSamples.length > 0) {
    const tol = Math.max(1, COLOR_TOLERANCE_BASE + COLOR_TOLERANCE_STEP * p.sensitivity);
    const labs = p.colorSamples.map((s) => rgbToLab(s[0], s[1], s[2]));
    let lastKey = -1;
    let lastHit = 0;
    for (let i = 0, j = 0; i < out.length; i++, j += 4) {
      const a = (img.data[j + 3] as number) / 255;
      const r = Math.round((img.data[j] as number) * a + 255 * (1 - a));
      const g = Math.round((img.data[j + 1] as number) * a + 255 * (1 - a));
      const b = Math.round((img.data[j + 2] as number) * a + 255 * (1 - a));
      const key = (r << 16) | (g << 8) | b;
      if (key !== lastKey) {
        lastKey = key;
        const [l, la, lb] = rgbToLab(r, g, b);
        lastHit = 0;
        for (const s of labs) {
          if (Math.hypot(l - s[0], la - s[1], lb - s[2]) <= tol) {
            lastHit = 1;
            break;
          }
        }
      }
      out[i] = lastHit;
    }
    return { mask: { width: w, height: h, data: out }, method: 'color', bimodality: 1 };
  }

  const gray = toGray(img);
  const { threshold, bimodality } = otsu(gray);
  const shift = 1 + SENSITIVITY_STEP * p.sensitivity;
  if (bimodality >= BIMODAL_ETA) {
    // Otsu thresholds sit mid-gap, so the shift is a share of the gray range, not of the threshold.
    const level = threshold + p.sensitivity * SENSITIVITY_STEP * 255;
    for (let i = 0; i < out.length; i++) out[i] = (gray.data[i] as number) <= level ? 1 : 0;
    return { mask: { width: w, height: h, data: out }, method: 'otsu', bimodality };
  }
  const { t, bw } = sauvolaThresholds(gray, o.windowPx ?? 83);
  const sureInk = Math.min(threshold, SURE_INK_CAP);
  for (let y = 0; y < h; y++) {
    const row = ((y / BLOCK) | 0) * bw;
    for (let x = 0; x < w; x++) {
      const v = gray.data[y * w + x] as number;
      const local = (t[row + ((x / BLOCK) | 0)] as number) * shift;
      out[y * w + x] = v < local || v <= sureInk ? 1 : 0;
    }
  }
  return { mask: { width: w, height: h, data: out }, method: 'sauvola', bimodality };
}
