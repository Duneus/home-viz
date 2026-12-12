import { describe, expect, it } from 'vitest';
import { edt } from '../src/morph';
import {
  binarize,
  buildWallMask,
  consolidateFineHatch,
  despeckle,
  dominantOrientation,
  skeletonize,
  typicalThicknessPx,
} from '../src/stages';
import type { RgbaImage } from '../src/types';
import { countOn, drawLine, emptyMask, fillRect, grayFrom, rgbaFromGray, rgbaFromMask } from './helpers';

describe('binarize', () => {
  it('uses global Otsu on a bimodal image and picks the dark class as ink', () => {
    const img = rgbaFromMask(
      (() => {
        const m = emptyMask(80, 40);
        fillRect(m, 10, 10, 70, 18);
        return m;
      })(),
    );
    const r = binarize(img, { colorSamples: [], sensitivity: 0 });
    expect(r.method).toBe('otsu');
    expect(r.bimodality).toBeGreaterThan(0.9);
    expect(countOn(r.mask)).toBe(60 * 8);
  });

  it('falls back to Sauvola on a light-filled partition that a global threshold would miss', () => {
    // 200 px wide page: black walls (0), light partitions (200) and a big mid-gray shaded area (140)
    const g = grayFrom(200, 120, (x, y) => {
      if (y >= 20 && y < 27 && x >= 10 && x < 190) return 200; // light partition, 7 px
      if (y >= 60 && y < 66 && x >= 10 && x < 190) return 0; // dark wall
      if (y >= 80 && x >= 100) return 140; // shaded tile area
      return 255;
    });
    const r = binarize(rgbaFromGray(g), { colorSamples: [], sensitivity: 0 }, { windowPx: 60 });
    expect(r.method).toBe('sauvola');
    expect(r.mask.data[23 * 200 + 100]).toBe(1); // light partition is ink
    expect(r.mask.data[63 * 200 + 100]).toBe(1); // dark wall is ink
    expect(r.mask.data[110 * 200 + 150]).toBe(0); // the flat shaded area is not
    expect(r.mask.data[40 * 200 + 100]).toBe(0);
  });

  it('colour path keeps pixels near any sample and sensitivity widens the tolerance', () => {
    const img: RgbaImage = {
      width: 3,
      height: 1,
      data: Uint8ClampedArray.of(200, 30, 30, 255, 215, 40, 40, 255, 20, 20, 200, 255),
    };
    const samples: Array<[number, number, number]> = [[200, 30, 30]];
    const base = binarize(img, { colorSamples: samples, sensitivity: 0 });
    expect(base.method).toBe('color');
    expect(Array.from(base.mask.data)).toEqual([1, 1, 0]);
    const strict = binarize(img, { colorSamples: samples, sensitivity: -2 });
    const loose = binarize(img, { colorSamples: samples, sensitivity: 2 });
    expect(countOn(strict.mask)).toBeLessThanOrEqual(countOn(base.mask));
    expect(countOn(loose.mask)).toBeGreaterThanOrEqual(countOn(base.mask));
  });

  it('sensitivity shifts the Otsu threshold towards more ink', () => {
    const g = grayFrom(100, 10, (x) => (x < 20 ? 0 : x < 40 ? 150 : 255));
    const counts = ([-2, 0, 2] as const).map((s) =>
      countOn(binarize(rgbaFromGray(g), { colorSamples: [], sensitivity: s }).mask),
    );
    expect(counts[0]).toBeLessThanOrEqual(counts[1] as number);
    expect(counts[1]).toBeLessThanOrEqual(counts[2] as number);
  });
});

describe('consolidateFineHatch', () => {
  it('turns 1 px hatch strokes spaced 3 cm (2 px) apart into a solid band, without fusing a stroke 6 cm away', () => {
    const m = emptyMask(60, 40);
    for (const y of [10, 13, 16, 19]) fillRect(m, 5, y, 55, y + 1); // 2 px gaps
    fillRect(m, 5, 30, 55, 31); // lone stroke 6 px below
    const c = consolidateFineHatch(m, 1.5);
    for (let y = 10; y <= 19; y++) expect(c.data[y * 60 + 30]).toBe(1);
    expect(c.data[25 * 60 + 30]).toBe(0);
    expect(c.data[28 * 60 + 30]).toBe(0);
  });
});

describe('despeckle', () => {
  it('drops tiny blobs and glyph-sized components but keeps a wall piece and a column', () => {
    const m = emptyMask(100, 60);
    fillRect(m, 10, 10, 12, 12); // 2x2 speck: below (3 cm)^2
    fillRect(m, 30, 10, 36, 16); // 6x6 px glyph: bbox 9 cm < 10 cm on both axes
    fillRect(m, 50, 10, 90, 15); // wall: long
    fillRect(m, 10, 30, 22, 42); // 12x12 px column (18 cm): bigger than 10 cm
    const d = despeckle(m, 1.5, 5);
    expect(d.data[10 * 100 + 10]).toBe(0);
    expect(d.data[12 * 100 + 32]).toBe(0);
    expect(d.data[12 * 100 + 70]).toBe(1);
    expect(d.data[35 * 100 + 15]).toBe(1);
  });
});

describe('buildWallMask', () => {
  it('removes strokes thinner than the minimum thickness', () => {
    const m = emptyMask(100, 40);
    fillRect(m, 5, 5, 95, 12); // 7 px = 10 cm wall
    fillRect(m, 5, 25, 95, 27); // 2 px = 3 cm line
    const { mask } = buildWallMask(m, 1.5, { minCm: 5, maxCm: 50 });
    expect(mask.data[8 * 100 + 50]).toBe(1);
    expect(mask.data[25 * 100 + 50]).toBe(0);
  });

  it('keeps a wall that touches a shaded square (R2-2a) and removes the square', () => {
    // max 50 cm = 33 px; the square is 90 x 90 px (135 cm), the wall 7 px thick running into it
    const m = emptyMask(260, 140);
    fillRect(m, 100, 20, 190, 110); // shaded block
    fillRect(m, 5, 60, 100, 67); // wall touching the block's left side
    const { mask, overThickRemovedFraction } = buildWallMask(m, 1.5, { minCm: 5, maxCm: 50 });
    expect(mask.data[63 * 260 + 40]).toBe(1);
    expect(mask.data[63 * 260 + 94]).toBe(1);
    expect(mask.data[65 * 260 + 145]).toBe(0);
    expect(overThickRemovedFraction).toBeGreaterThan(0.5);
    // no sliver of the block survives: everything left of x = 100 or thin
    let leftover = 0;
    for (let y = 0; y < 140; y++) for (let x = 105; x < 190; x++) leftover += mask.data[y * 260 + x] as number;
    expect(leftover).toBe(0);
  });

  it('does not touch walls up to the maximum thickness', () => {
    const m = emptyMask(120, 80);
    fillRect(m, 10, 20, 110, 20 + 33); // 50 cm
    const { mask, overThickRemovedFraction } = buildWallMask(m, 1.5, { minCm: 5, maxCm: 50 });
    expect(overThickRemovedFraction).toBe(0);
    expect(countOn(mask)).toBeGreaterThan(0.95 * countOn(m));
  });
});

describe('typicalThicknessPx / dominantOrientation', () => {
  it('measures the mode of the skeleton thickness for bars of 5 to 12 px, horizontal and diagonal', () => {
    for (const t of [5, 6, 7, 8, 9, 12]) {
      const m = emptyMask(200, 80);
      fillRect(m, 10, 30, 190, 30 + t);
      const est = typicalThicknessPx(m, skeletonize(m), edt(m, 1));
      expect(Math.abs(est - t)).toBeLessThanOrEqual(0.75);
    }
    const d = emptyMask(200, 200);
    drawLine(d, 20, 20, 180, 180, 8);
    expect(Math.abs(typicalThicknessPx(d, skeletonize(d), edt(d, 1)) - 8)).toBeLessThanOrEqual(1.2);
  });

  it('returns 0 for an empty skeleton', () => {
    const m = emptyMask(10, 10);
    expect(typicalThicknessPx(m, m, edt(m, 1))).toBe(0);
  });

  it('finds 0 for an axis-aligned plan and the skew of a rotated one', () => {
    const gray = grayFrom(10, 10, () => 255);
    const m = emptyMask(300, 300);
    fillRect(m, 20, 20, 280, 27);
    fillRect(m, 20, 20, 27, 280);
    fillRect(m, 20, 273, 280, 280);
    expect(dominantOrientation(gray, m)).toBeLessThan(0.5);

    // anti-aliased lines rotated by 4 degrees (4x4 supersampling), as a scanned or rasterized plan would be
    const rad = (4 * Math.PI) / 180;
    const inside = (x: number, y: number): boolean => {
      const u = (x - 150) * Math.cos(rad) + (y - 150) * Math.sin(rad) + 150;
      const v = -(x - 150) * Math.sin(rad) + (y - 150) * Math.cos(rad) + 150;
      return (
        (u >= 40 && u <= 260 && ((v >= 47 && v < 54) || (v >= 137 && v < 144))) ||
        (v >= 40 && v <= 260 && u >= 47 && u < 54)
      );
    };
    const aa = grayFrom(300, 300, (x, y) => {
      let hit = 0;
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) hit += inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4) ? 1 : 0;
      return Math.round(255 * (1 - hit / 16));
    });
    const skew = { width: 300, height: 300, data: aa.data.map((v) => (v < 128 ? 1 : 0)) };
    const found = dominantOrientation(aa, skew);
    expect(found).toBeGreaterThan(3);
    expect(found).toBeLessThan(5);
  });

  it('is not pulled away by a few 45 degree walls', () => {
    const gray = grayFrom(10, 10, () => 255);
    const m = emptyMask(300, 300);
    fillRect(m, 20, 20, 280, 27);
    fillRect(m, 20, 150, 280, 157);
    fillRect(m, 20, 20, 27, 280);
    drawLine(m, 100, 100, 160, 160, 7);
    const a = dominantOrientation(gray, m);
    expect(Math.min(a, 90 - a)).toBeLessThan(1);
  });
});
