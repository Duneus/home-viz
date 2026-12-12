import jpeg from 'jpeg-js';
import type { RgbaImage } from '../src/types';

/** JPEG round trip at quality 60 (R-19 noisy plans). The result is opaque. */
export function jpegRoundTrip(img: RgbaImage, quality = 60): RgbaImage {
  const data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  const encoded = jpeg.encode({ width: img.width, height: img.height, data }, quality);
  const decoded = jpeg.decode(encoded.data, { useTArray: true, formatAsRGBA: true });
  return { width: decoded.width, height: decoded.height, data: new Uint8ClampedArray(decoded.data) };
}
