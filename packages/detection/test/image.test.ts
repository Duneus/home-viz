import { describe, expect, it } from 'vitest';
import { deltaE76, resampleToWorking, toGray } from '../src/image';
import type { RgbaImage } from '../src/types';

const solid = (w: number, h: number, rgba: [number, number, number, number]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};

describe('resampleToWorking', () => {
  it('area-averages: a black/white checker becomes mid-gray at an exact factor', () => {
    const img = solid(4, 4, [255, 255, 255, 255]);
    for (const [x, y] of [
      [0, 0],
      [1, 1],
      [2, 0],
      [3, 1],
      [0, 2],
      [1, 3],
      [2, 2],
      [3, 3],
    ] as const) {
      img.data.set([0, 0, 0, 255], (y * 4 + x) * 4);
    }
    const { image, cmPerWorkPx } = resampleToWorking(img, 0.75, { targetCmPerPx: 1.5 });
    expect(cmPerWorkPx).toBeCloseTo(1.5, 9);
    expect(image.width).toBe(2);
    expect(Array.from(image.data.slice(0, 4))).toEqual([128, 128, 128, 255]);
  });

  it('never upscales and returns the very same image when the scan is already coarser', () => {
    const img = solid(10, 10, [1, 2, 3, 255]);
    const out = resampleToWorking(img, 3);
    expect(out.image).toBe(img);
    expect(out.cmPerWorkPx).toBe(3);
  });

  it('caps the long side at 4000 px and reports the exact new scale', () => {
    const img = solid(9000, 30, [0, 0, 0, 255]);
    const { image, cmPerWorkPx } = resampleToWorking(img, 1);
    expect(image.width).toBeLessThanOrEqual(4000);
    expect(cmPerWorkPx).toBeCloseTo(9000 / 4000, 6);
  });

  it('does not bleed the colour of transparent pixels', () => {
    const img = solid(2, 1, [255, 0, 0, 0]);
    img.data.set([0, 0, 0, 255], 4);
    const { image } = resampleToWorking(img, 1.5, { targetCmPerPx: 3 });
    expect(Array.from(image.data.slice(0, 3))).toEqual([0, 0, 0]);
    expect(image.data[3]).toBe(128);
  });
});

describe('toGray / deltaE76', () => {
  it('flattens alpha onto white and uses luma weights', () => {
    const g = toGray({ width: 3, height: 1, data: Uint8ClampedArray.of(0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255) });
    expect(Array.from(g.data)).toEqual([0, 255, 76]);
  });

  it('matches known CIE76 values', () => {
    expect(deltaE76([255, 255, 255], [255, 255, 255])).toBe(0);
    expect(deltaE76([0, 0, 0], [255, 255, 255])).toBeCloseTo(100, 0);
    expect(deltaE76([255, 0, 0], [0, 255, 0])).toBeCloseTo(170.6, 0);
  });
});
