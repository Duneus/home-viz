import type { Vec2 } from '@hvm/domain';
import type { Mask, RgbaImage } from '../types';
import type { Rng } from './rng';

/**
 * Raster primitives for the synthetic generator. All coordinates are pixels; pixel (i, j) has its centre at
 * (i + .5, j + .5), so continuous plan coordinates divided by cm/px land exactly on the image.
 */

export type Rgb3 = readonly [number, number, number];

/** Box-averages `k` x `k` blocks (anti-aliasing for a plan drawn at k times the resolution). */
export function downsampleBox(img: RgbaImage, k: number): RgbaImage {
  const width = Math.floor(img.width / k);
  const height = Math.floor(img.height / k);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < k; dy++) {
        for (let dx = 0; dx < k; dx++) {
          const i = ((y * k + dy) * img.width + x * k + dx) * 4;
          r += img.data[i] as number;
          g += img.data[i + 1] as number;
          b += img.data[i + 2] as number;
        }
      }
      const o = (y * width + x) * 4;
      data[o] = Math.round(r / (k * k));
      data[o + 1] = Math.round(g / (k * k));
      data[o + 2] = Math.round(b / (k * k));
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

export function createImage(width: number, height: number, fill: Rgb3 = [255, 255, 255]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

export function createMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) };
}

/** Even-odd scanline fill; calls `span(y, x0, x1)` with a half-open pixel range for every covered row. */
export function scanPolygon(
  pts: readonly Vec2[],
  width: number,
  height: number,
  span: (y: number, x0: number, x1: number) => void,
): void {
  if (pts.length < 3) return;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of pts) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const y0 = Math.max(0, Math.ceil(minY - 0.5));
  const y1 = Math.min(height - 1, Math.floor(maxY - 0.5));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i] as Vec2;
      const q = pts[(i + 1) % pts.length] as Vec2;
      if (p.y === q.y) continue;
      if (yc >= Math.min(p.y, q.y) && yc < Math.max(p.y, q.y)) xs.push(p.x + ((yc - p.y) / (q.y - p.y)) * (q.x - p.x));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil((xs[k] as number) - 0.5));
      const x1 = Math.min(width, Math.ceil((xs[k + 1] as number) - 0.5));
      if (x1 > x0) span(y, x0, x1);
    }
  }
}

export function fillPolygon(img: RgbaImage, pts: readonly Vec2[], color: Rgb3): void {
  scanPolygon(pts, img.width, img.height, (y, x0, x1) => {
    for (let x = x0; x < x1; x++) {
      const o = (y * img.width + x) * 4;
      img.data[o] = color[0];
      img.data[o + 1] = color[1];
      img.data[o + 2] = color[2];
    }
  });
}

export function fillPolygonMask(mask: Mask, pts: readonly Vec2[], value: 0 | 1): void {
  scanPolygon(pts, mask.width, mask.height, (y, x0, x1) => {
    mask.data.fill(value, y * mask.width + x0, y * mask.width + x1);
  });
}

export function rectPoly(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** A line as a quad of width max(w, 1.1) px, so a 1 px line has no holes. */
export function linePoly(a: Vec2, b: Vec2, widthPx: number): Vec2[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const h = Math.max(widthPx, 1.1) / 2;
  const nx = (-dy / l) * h;
  const ny = (dx / l) * h;
  return [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
}

export function drawLine(img: RgbaImage, a: Vec2, b: Vec2, widthPx: number, color: Rgb3): void {
  fillPolygon(img, linePoly(a, b, widthPx), color);
}

export function drawPolyline(img: RgbaImage, pts: readonly Vec2[], widthPx: number, color: Rgb3, closed = false): void {
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) drawLine(img, pts[i] as Vec2, pts[(i + 1) % pts.length] as Vec2, widthPx, color);
}

export function drawRect(img: RgbaImage, x0: number, y0: number, x1: number, y1: number, w: number, color: Rgb3): void {
  drawPolyline(img, rectPoly(x0, y0, x1, y1), w, color, true);
}

/** Arc from angle `a0` to `a1` (radians, y down). */
export function drawArc(
  img: RgbaImage,
  c: Vec2,
  r: number,
  a0: number,
  a1: number,
  widthPx: number,
  color: Rgb3,
): void {
  const steps = Math.max(8, Math.ceil((Math.abs(a1 - a0) * r) / 3));
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
  }
  drawPolyline(img, pts, widthPx, color);
}

export function drawCircle(img: RgbaImage, c: Vec2, r: number, widthPx: number, color: Rgb3): void {
  drawArc(img, c, r, 0, Math.PI * 2, widthPx, color);
}

/** Erodes by `radius` px with a 4-neighbourhood. Pixels outside the image count as background. */
export function erodeMask(mask: Mask, radius: number): Mask {
  const { width: w, height: h } = mask;
  let cur = mask.data;
  for (let r = 0; r < radius; r++) {
    const out = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (cur[i] && cur[i - 1] && cur[i + 1] && cur[i - w] && cur[i + w]) out[i] = 1;
      }
    }
    cur = out;
  }
  return { width: w, height: h, data: cur === mask.data ? mask.data.slice() : cur };
}

/** Separable Gaussian blur, edge-clamped, in place. */
export function gaussianBlur(img: RgbaImage, sigma: number): void {
  if (sigma <= 0) return;
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const k: number[] = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] = (k[i] as number) / sum;
  const { width: w, height: h, data } = img;
  const tmp = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = -radius; i <= radius; i++) {
        const xx = Math.min(w - 1, Math.max(0, x + i));
        const o = (y * w + xx) * 4;
        const f = k[i + radius] as number;
        r += (data[o] as number) * f;
        g += (data[o + 1] as number) * f;
        b += (data[o + 2] as number) * f;
      }
      const t = (y * w + x) * 3;
      tmp[t] = r;
      tmp[t + 1] = g;
      tmp[t + 2] = b;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = -radius; i <= radius; i++) {
        const yy = Math.min(h - 1, Math.max(0, y + i));
        const t = (yy * w + x) * 3;
        const f = k[i + radius] as number;
        r += (tmp[t] as number) * f;
        g += (tmp[t + 1] as number) * f;
        b += (tmp[t + 2] as number) * f;
      }
      const o = (y * w + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
    }
  }
}

/** Adds the same Gaussian luminance noise to all three channels, in place. */
export function addGaussianNoise(img: RgbaImage, sigma: number, rng: Rng): void {
  if (sigma <= 0) return;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = rng.gauss() * sigma;
    d[i] = (d[i] as number) + n;
    d[i + 1] = (d[i + 1] as number) + n;
    d[i + 2] = (d[i + 2] as number) + n;
  }
}

/**
 * Rotates content by `deg` about the image centre: a point p moves to R(deg)(p - c) + c, with R the plan rotation
 * (clockwise on screen, y down). Bilinear, white background, same size as the input.
 */
export function rotateImage(img: RgbaImage, deg: number): RgbaImage {
  if (deg === 0) return img;
  const { width: w, height: h } = img;
  const out = createImage(w, h);
  const cos = Math.cos((deg * Math.PI) / 180);
  const sin = Math.sin((deg * Math.PI) / 180);
  const cx = w / 2;
  const cy = h / 2;
  const sample = (x: number, y: number, c: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? 255 : (img.data[(y * w + x) * 4 + c] as number);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const sx = cos * dx + sin * dy + cx - 0.5;
      const sy = -sin * dx + cos * dy + cy - 0.5;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        out.data[o + c] =
          sample(x0, y0, c) * (1 - fx) * (1 - fy) +
          sample(x0 + 1, y0, c) * fx * (1 - fy) +
          sample(x0, y0 + 1, c) * (1 - fx) * fy +
          sample(x0 + 1, y0 + 1, c) * fx * fy;
      }
    }
  }
  return out;
}
