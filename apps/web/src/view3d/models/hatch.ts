import { BoxGeometry, CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/** Edge length (m) of one repeat of the hatch pattern. */
const HATCH_PERIOD_M = 0.25;

/**
 * A W x H x D box (metres) whose UVs are scaled to metres, so the hatch lines keep their spacing and thickness at
 * any size (a unit box stretched by the instance scale would not).
 */
export function hatchedBoxGeometry(width: number, height: number, depth: number): BoxGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  const uv = geometry.getAttribute('uv');
  // BoxGeometry faces are +x, -x, +y, -y, +z, -z with 4 vertices each; (u, v) span the face's two axes.
  const spans: [number, number][] = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = spans[face] ?? [1, 1];
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      uv.setXY(i, (uv.getX(i) * su) / HATCH_PERIOD_M, (uv.getY(i) * sv) / HATCH_PERIOD_M);
    }
  }
  uv.needsUpdate = true;
  return geometry;
}

let texture: Texture | null = null;

/** Diagonal red stripes on a pale ground; created on first use (needs a DOM canvas). */
export function hatchTexture(): Texture {
  if (texture) return texture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f3e3e1';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#c4554d';
    ctx.lineWidth = 7;
    for (const offset of [-size, 0, size]) {
      ctx.beginPath();
      ctx.moveTo(offset, size);
      ctx.lineTo(offset + size, 0);
      ctx.stroke();
    }
  }
  texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
