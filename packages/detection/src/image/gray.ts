import type { GrayImage, RgbaImage } from '../types';

/** Luma (Rec. 601) with alpha flattened onto white. */
export function toGray(img: RgbaImage): GrayImage {
  const { width, height, data } = img;
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    const a = (data[j + 3] as number) / 255;
    const luma = 0.299 * (data[j] as number) + 0.587 * (data[j + 1] as number) + 0.114 * (data[j + 2] as number);
    out[i] = Math.round(luma * a + 255 * (1 - a));
  }
  return { width, height, data: out };
}
