import type { Vec2 } from '@hvm/domain';
import type { GroundTruthFile, GroundTruthTag } from '../bench/groundTruth';
import { drawDimensions, drawOpenings, drawRooms, drawShaded, drawTitleBlock, Pen } from './decor';
import { drawWalls, type WallStyle } from './drawWalls';
import { generateLayout, type LRect } from './layout';
import { addGaussianNoise, createImage, downsampleBox, gaussianBlur, rotateImage } from './raster';
import { mulberry32, seedFor } from './rng';
import { wallSolids } from './solids';
import type { SynthOptions, SynthPlan, SynthVariant } from './types';

const VARIANT_SALT: Record<SynthVariant, number> = {
  'clean-filled': 1,
  'clean-hatched-fine': 2,
  'light-fill': 3,
  'shaded-touching': 4,
  outlined: 5,
  'hatched-coarse': 6,
};

const VARIANT_TAGS: Record<SynthVariant, GroundTruthTag[]> = {
  'clean-filled': ['filled'],
  'clean-hatched-fine': ['hatched-fine'],
  'light-fill': ['light-fill', 'filled'],
  'shaded-touching': ['filled', 'shaded-touching'],
  outlined: ['outlined'],
  'hatched-coarse': ['hatched-coarse'],
};

const WALL_DARK = [38, 38, 38] as const;

/** cm per px range of the default scale; fine hatching needs a scale that resolves strokes <= 3 cm apart. */
const SCALE_RANGE: Record<SynthVariant, [number, number]> = {
  'clean-filled': [0.8, 2.5],
  'clean-hatched-fine': [0.8, 1.5],
  'light-fill': [0.8, 2.5],
  'shaded-touching': [0.8, 2.5],
  outlined: [0.8, 2.5],
  'hatched-coarse': [0.8, 2.5],
};

export function generatePlan(o: SynthOptions): SynthPlan {
  const rng = mulberry32(seedFor(o.seed, VARIANT_SALT[o.variant]));
  const [sLo, sHi] = SCALE_RANGE[o.variant];
  const seededScale = rng.range(sLo, sHi);
  const s = o.cmPerPx ?? seededScale;

  // Canvas (cm) and the area the building(s) may use.
  const ml = rng.int(250, 350);
  const mr = rng.int(250, 350);
  const mt = rng.int(280, 350);
  const mb = rng.int(480, 550);
  const bw = rng.int(80, 150) * 10;
  const bh = rng.int(60, 100) * 10;
  let widthPx: number;
  let heightPx: number;
  if (o.longSidePx) {
    widthPx = o.longSidePx;
    heightPx = Math.round((o.longSidePx * 2) / 3);
  } else {
    widthPx = Math.ceil((bw + ml + mr) / s);
    heightPx = Math.ceil((bh + mt + mb) / s);
  }
  const canvas: LRect = { x0: 0, y0: 0, x1: widthPx * s, y1: heightPx * s };
  const area: LRect = { x0: ml, y0: mt, x1: canvas.x1 - mr, y1: canvas.y1 - mb };
  const title: LRect = { x0: canvas.x1 - mr - 540, y0: canvas.y1 - mb + 80, x1: canvas.x1 - mr, y1: canvas.y1 - 60 };

  const layout = generateLayout(rng, {
    area,
    exteriorCm: rng.int(20, 30),
    interiorCm: rng.int(8, 14),
    shaded: o.variant === 'shaded-touching',
    keepOut: [{ x0: title.x0 - 60, y0: title.y0 - 60, x1: title.x1 + 60, y1: title.y1 + 60 }],
    canvas,
  });

  // Everything is drawn at `ss` times the resolution and box-averaged down, so edges are anti-aliased like a scan or an
  // exported plan rather than 1-bit. The 4000 px timing plans are drawn directly (their cost is the point).
  const ss = o.supersample ?? (o.longSidePx ? 1 : 2);
  const sr = s / ss;
  const hi = createImage(widthPx * ss, heightPx * ss);
  const pen = new Pen(hi, sr, rng);
  drawShaded(pen, layout.shaded);
  drawRooms(pen, layout.rooms, layout.walls[0] ? 40 : 40);
  const solids = wallSolids(layout.walls, layout.openings);
  drawWalls(hi, solids, sr, wallStyle(o.variant, sr, ss, layout.walls, rng.range(0.4, 0.6)));
  drawOpenings(pen, layout.walls, layout.openings);
  drawDimensions(pen, layout.bounds, layout.walls);
  drawTitleBlock(pen, title);

  // Calibration: a horizontal span along the top margin, in raster px.
  const calLen = Math.min(widthPx * 0.4, Math.round(600 / s));
  let p1: Vec2 = { x: Math.round(widthPx * 0.1), y: Math.round((mt * 0.3) / s) };
  let p2: Vec2 = { x: p1.x + calLen, y: p1.y };

  const img = ss > 1 ? downsampleBox(hi, ss) : hi;
  let image = img;
  let walls = layout.walls.map((w) => ({ a: w.a, b: w.b, thicknessCm: w.thicknessCm }));
  if (o.noisy) {
    const { rotateDeg, gaussianSigma, blurPx } = o.noisy;
    image = rotateImage(img, rotateDeg);
    gaussianBlur(image, blurPx);
    addGaussianNoise(image, gaussianSigma, rng);
    const rot = (p: Vec2): Vec2 => rotateAbout(p, rotateDeg, { x: (widthPx * s) / 2, y: (heightPx * s) / 2 });
    walls = walls.map((w) => ({ ...w, a: rot(w.a), b: rot(w.b) }));
    const toPx = (p: Vec2): Vec2 => ({ x: p.x / s, y: p.y / s });
    const back = (p: Vec2): Vec2 => toPx(rot({ x: p.x * s, y: p.y * s }));
    p1 = back(p1);
    p2 = back(p2);
  }

  const truth: Omit<GroundTruthFile, 'raster'> = {
    version: 1,
    source: 'synthetic',
    calibration: { p1, p2, lengthCm: Math.hypot(p2.x - p1.x, p2.y - p1.y) * s },
    roiPx: { x: 0, y: 0, width: widthPx, height: heightPx },
    tags: [o.noisy ? 'noisy' : 'clean', ...VARIANT_TAGS[o.variant]],
    walls,
    openings: layout.openings.map((op) => ({
      wall: op.wall,
      offsetCm: op.offsetCm,
      widthCm: op.widthCm,
      type: op.type,
    })),
  };
  return { image, truth };
}

function wallStyle(
  variant: SynthVariant,
  s: number,
  ss: number,
  walls: readonly { thicknessCm: number; kind: string }[],
  coarseFactor: number,
): WallStyle {
  const outlinePx = Math.max(1, Math.round(2 / s));
  const interior = walls.find((w) => w.kind === 'interior')?.thicknessCm ?? 10;
  switch (variant) {
    case 'light-fill':
      return { kind: 'light-fill', dark: WALL_DARK, light: [172, 172, 172] };
    case 'clean-hatched-fine':
      // diagonal pitch p px gives a perpendicular stroke spacing of p / sqrt(2) px; keep it <= 2.8 cm
      return {
        kind: 'hatched-fine',
        dark: WALL_DARK,
        outlinePx,
        pitchPx: Math.max(2 * ss, Math.floor((2.8 * Math.SQRT2) / s)),
        strokePx: ss,
      };
    case 'hatched-coarse':
      return {
        kind: 'hatched-coarse',
        dark: WALL_DARK,
        outlinePx,
        pitchPx: Math.max(3 * ss, Math.round((coarseFactor * interior * Math.SQRT2) / s)),
        strokePx: ss,
      };
    case 'outlined':
      return { kind: 'outlined', dark: WALL_DARK, outlinePx };
    default:
      return { kind: 'filled', dark: WALL_DARK };
  }
}

function rotateAbout(p: Vec2, deg: number, c: Vec2): Vec2 {
  const cos = Math.cos((deg * Math.PI) / 180);
  const sin = Math.sin((deg * Math.PI) / 180);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + cos * dx - sin * dy, y: c.y + sin * dx + cos * dy };
}
