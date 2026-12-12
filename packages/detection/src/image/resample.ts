import type { RgbaImage } from '../types';

export const WORKING_CM_PER_PX = 1.5;
export const MAX_WORKING_SIDE_PX = 4000;

interface Taps {
  start: Int32Array;
  count: Int32Array;
  offset: Int32Array;
  weights: Float32Array;
}

/** Box-filter taps: output i covers the source interval [i*f, (i+1)*f) with fractional edge weights. */
function boxTaps(outSize: number, srcSize: number, f: number): Taps {
  const start = new Int32Array(outSize);
  const count = new Int32Array(outSize);
  const offset = new Int32Array(outSize);
  const weights: number[] = [];
  for (let i = 0; i < outSize; i++) {
    const lo = i * f;
    const hi = Math.min(srcSize, (i + 1) * f);
    const s = Math.min(srcSize - 1, Math.floor(lo));
    const e = Math.max(s + 1, Math.min(srcSize, Math.ceil(hi)));
    start[i] = s;
    count[i] = e - s;
    offset[i] = weights.length;
    const first = weights.length;
    let sum = 0;
    for (let k = s; k < e; k++) {
      const wt = Math.max(0, Math.min(k + 1, hi) - Math.max(k, lo));
      weights.push(wt);
      sum += wt;
    }
    for (let k = first; k < weights.length; k++) {
      weights[k] = sum > 0 ? (weights[k] as number) / sum : 1 / (weights.length - first);
    }
  }
  return { start, count, offset, weights: Float32Array.from(weights) };
}

/**
 * Area-average to the working resolution: 1.5 cm/px, never upscaled, long side capped at 4000 px. Colour channels
 * are averaged alpha-weighted so transparent pixels do not bleed their (meaningless) colour. The returned
 * `cmPerWorkPx` is exact: work px p covers source px [p*f, (p+1)*f) with f = cmPerWorkPx / cmPerPx.
 */
export function resampleToWorking(
  img: RgbaImage,
  cmPerPx: number,
  opts: { targetCmPerPx?: number; maxSide?: number } = {},
): { image: RgbaImage; cmPerWorkPx: number } {
  const target = opts.targetCmPerPx ?? WORKING_CM_PER_PX;
  const maxSide = opts.maxSide ?? MAX_WORKING_SIDE_PX;
  const { width, height } = img;
  let f = Math.max(1, target / cmPerPx);
  f = Math.max(f, Math.max(width, height) / maxSide);
  if (f <= 1 + 1e-9) return { image: img, cmPerWorkPx: cmPerPx };

  const ow = Math.max(1, Math.floor(width / f));
  const oh = Math.max(1, Math.floor(height / f));
  const tx = boxTaps(ow, width, f);
  const ty = boxTaps(oh, height, f);
  const out = new Uint8ClampedArray(ow * oh * 4);
  const acc = new Float32Array(width * 4);
  const src = img.data;
  for (let oy = 0; oy < oh; oy++) {
    acc.fill(0);
    const y0 = ty.start[oy] as number;
    for (let k = 0; k < (ty.count[oy] as number); k++) {
      const wy = ty.weights[(ty.offset[oy] as number) + k] as number;
      const row = (y0 + k) * width * 4;
      for (let x = 0; x < width; x++) {
        const j = row + x * 4;
        const a = (src[j + 3] as number) * wy;
        const q = x * 4;
        acc[q] = (acc[q] as number) + (src[j] as number) * a;
        acc[q + 1] = (acc[q + 1] as number) + (src[j + 1] as number) * a;
        acc[q + 2] = (acc[q + 2] as number) + (src[j + 2] as number) * a;
        acc[q + 3] = (acc[q + 3] as number) + a;
      }
    }
    for (let ox = 0; ox < ow; ox++) {
      const x0 = tx.start[ox] as number;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < (tx.count[ox] as number); k++) {
        const wx = tx.weights[(tx.offset[ox] as number) + k] as number;
        const q = (x0 + k) * 4;
        r += (acc[q] as number) * wx;
        g += (acc[q + 1] as number) * wx;
        b += (acc[q + 2] as number) * wx;
        a += (acc[q + 3] as number) * wx;
      }
      const o = (oy * ow + ox) * 4;
      if (a > 0) {
        out[o] = r / a;
        out[o + 1] = g / a;
        out[o + 2] = b / a;
      }
      out[o + 3] = a;
    }
  }
  return { image: { width: ow, height: oh, data: out }, cmPerWorkPx: cmPerPx * f };
}
