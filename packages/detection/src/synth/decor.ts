import type { Vec2 } from '@hvm/domain';
import { addv, mul, unit } from '../bench/geom';
import type { RgbaImage } from '../types';
import type { LayoutOpening, LayoutWall, LRect, Shaded } from './layout';
import { drawArc, drawCircle, drawLine, drawPolyline, drawRect, fillPolygon, type Rgb3, rectPoly } from './raster';
import type { Rng } from './rng';

/** A pen that draws in plan cm onto a raster at `s` cm per px. */
export class Pen {
  constructor(
    readonly img: RgbaImage,
    readonly s: number,
    readonly rng: Rng,
  ) {}

  px(p: Vec2): Vec2 {
    return { x: p.x / this.s, y: p.y / this.s };
  }
  /** stroke width in px for a width in cm (never below 1 px) */
  lw(cm: number): number {
    return Math.max(1, Math.round(cm / this.s));
  }
  line(a: Vec2, b: Vec2, widthCm: number, color: Rgb3): void {
    drawLine(this.img, this.px(a), this.px(b), this.lw(widthCm), color);
  }
  rect(r: LRect, widthCm: number, color: Rgb3): void {
    drawRect(this.img, r.x0 / this.s, r.y0 / this.s, r.x1 / this.s, r.y1 / this.s, this.lw(widthCm), color);
  }
  fillRect(r: LRect, color: Rgb3): void {
    fillPolygon(this.img, rectPoly(r.x0 / this.s, r.y0 / this.s, r.x1 / this.s, r.y1 / this.s), color);
  }
  circle(c: Vec2, rCm: number, widthCm: number, color: Rgb3): void {
    drawCircle(this.img, this.px(c), rCm / this.s, this.lw(widthCm), color);
  }
  arc(c: Vec2, rCm: number, a0: number, a1: number, widthCm: number, color: Rgb3): void {
    drawArc(this.img, this.px(c), rCm / this.s, a0, a1, this.lw(widthCm), color);
  }
  poly(pts: Vec2[], widthCm: number, color: Rgb3, closed = false): void {
    drawPolyline(
      this.img,
      pts.map((p) => this.px(p)),
      this.lw(widthCm),
      color,
      closed,
    );
  }

  /** Random stroke "glyphs" that look like text to a thresholder: n characters of height `hCm` starting at (x, y). */
  word(x: number, y: number, hCm: number, n: number, color: Rgb3): number {
    if (hCm / this.s < 4) return 0;
    const cw = hCm * 0.55;
    const gap = hCm * 0.3;
    for (let i = 0; i < n; i++) {
      const gx = x + i * (cw + gap);
      const grid: Vec2[] = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) grid.push({ x: gx + (c * cw) / 2, y: y + (r * hCm) / 2 });
      const strokes = this.rng.int(2, 4);
      for (let k = 0; k < strokes; k++) {
        const p = this.rng.pick(grid);
        const q = this.rng.pick(grid);
        if (p !== q) this.line(p, q, hCm * 0.07, color);
      }
    }
    return n * (cw + gap);
  }
}

export const INK: Rgb3 = [38, 38, 38];
const DIM_INK: Rgb3 = [70, 70, 70];
const FURN_INK: Rgb3 = [110, 110, 110];

/** Door leaf and swing arc, window line-triple. Drawn after the wall band has been cut open. */
export function drawOpenings(pen: Pen, walls: readonly LayoutWall[], openings: readonly LayoutOpening[]): void {
  for (const o of openings) {
    const w = walls[o.wall] as LayoutWall;
    const u = unit(w);
    const n = { x: u.y, y: -u.x }; // left normal (A§4.1)
    const c = addv(w.a, mul(u, o.offsetCm));
    const s = addv(c, mul(u, -o.widthCm / 2));
    const e = addv(c, mul(u, o.widthCm / 2));
    const h = w.thicknessCm / 2;
    if (o.type === 'window') {
      for (const k of [-h * 0.66, 0, h * 0.66]) pen.line(addv(s, mul(n, k)), addv(e, mul(n, k)), 1.5, INK);
      pen.line(addv(s, mul(n, -h)), addv(s, mul(n, h)), 1.5, INK);
      pen.line(addv(e, mul(n, -h)), addv(e, mul(n, h)), 1.5, INK);
    } else if (o.type === 'door') {
      const hinge = o.hinge === 'start' ? s : e;
      const free = o.hinge === 'start' ? e : s;
      const leafDir = mul(n, o.swing);
      const tip = addv(hinge, mul(leafDir, o.widthCm));
      pen.line(hinge, tip, 3, INK);
      const a0 = Math.atan2(free.y - hinge.y, free.x - hinge.x);
      const cross = (free.x - hinge.x) * leafDir.y - (free.y - hinge.y) * leafDir.x;
      pen.arc(hinge, o.widthCm, a0, a0 + (cross >= 0 ? Math.PI / 2 : -Math.PI / 2), 1.5, INK);
    }
  }
}

const SHADE_TONES: readonly Rgb3[] = [
  [205, 205, 205],
  [196, 208, 218],
  [214, 206, 196],
  [188, 188, 188],
];

/** Shaded or tiled floor areas; drawn under the walls so they touch them. */
export function drawShaded(pen: Pen, shaded: readonly Shaded[]): void {
  for (const sh of shaded) {
    const tone = pen.rng.pick(SHADE_TONES);
    pen.fillRect(sh.rect, tone);
    const grout: Rgb3 = [tone[0] - 22, tone[1] - 22, tone[2] - 22];
    const tile = 40;
    for (let x = sh.rect.x0 + tile; x < sh.rect.x1; x += tile)
      pen.line({ x, y: sh.rect.y0 }, { x, y: sh.rect.y1 }, 1, grout);
    for (let y = sh.rect.y0 + tile; y < sh.rect.y1; y += tile)
      pen.line({ x: sh.rect.x0, y }, { x: sh.rect.x1, y }, 1, grout);
    if (sh.kind === 'balcony') pen.rect(sh.rect, 2, INK);
  }
}

/** Rooms: label, a few furniture outlines. */
export function drawRooms(pen: Pen, rooms: readonly LRect[], inset: number): void {
  for (const r of rooms) {
    const w = r.x1 - r.x0;
    const h = r.y1 - r.y0;
    if (Math.min(w, h) < 260) continue;
    const inner: LRect = { x0: r.x0 + inset, y0: r.y0 + inset, x1: r.x1 - inset, y1: r.y1 - inset };
    pen.word((r.x0 + r.x1) / 2 - 80, (r.y0 + r.y1) / 2 - 15, 28, pen.rng.int(4, 8), INK);
    for (let k = 0; k < pen.rng.int(1, 3); k++) drawFurniture(pen, inner);
  }
}

function drawFurniture(pen: Pen, area: LRect): void {
  const rng = pen.rng;
  const kinds = ['bed', 'sofa', 'table', 'round', 'wardrobe', 'counter', 'tub'] as const;
  const kind = rng.pick(kinds);
  const dims: Record<(typeof kinds)[number], [number, number]> = {
    bed: [160, 200],
    sofa: [200, 90],
    table: [140, 80],
    round: [100, 100],
    wardrobe: [180, 60],
    counter: [240, 60],
    tub: [170, 75],
  };
  const [fw, fh] = dims[kind];
  const flip = rng.chance(0.5);
  const w = flip ? fh : fw;
  const h = flip ? fw : fh;
  const spanX = area.x1 - area.x0 - w - 40;
  const spanY = area.y1 - area.y0 - h - 40;
  if (spanX < 0 || spanY < 0) return;
  const x0 = area.x0 + 20 + rng.range(0, spanX);
  const y0 = area.y0 + 20 + rng.range(0, spanY);
  const r: LRect = { x0, y0, x1: x0 + w, y1: y0 + h };
  pen.rect(r, 2, FURN_INK);
  if (kind === 'bed')
    pen.rect({ x0: x0 + 10, y0: y0 + 10, x1: x0 + w - 10, y1: y0 + Math.min(w, h) * 0.3 }, 1.5, FURN_INK);
  else if (kind === 'sofa') pen.rect({ x0: x0 + 8, y0: y0 + 8, x1: r.x1 - 8, y1: r.y1 - 8 }, 1.5, FURN_INK);
  else if (kind === 'wardrobe') {
    pen.line({ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y1 }, 1.5, FURN_INK);
    pen.line({ x: r.x0, y: r.y1 }, { x: r.x1, y: r.y0 }, 1.5, FURN_INK);
  } else if (kind === 'round') pen.circle({ x: x0 + w / 2, y: y0 + h / 2 }, w / 2, 2, FURN_INK);
  else if (kind === 'table') {
    for (const cx of [x0 + w * 0.25, x0 + w * 0.75]) {
      pen.rect({ x0: cx - 22, y0: y0 - 50, x1: cx + 22, y1: y0 - 6 }, 1.5, FURN_INK);
      pen.rect({ x0: cx - 22, y0: r.y1 + 6, x1: cx + 22, y1: r.y1 + 50 }, 1.5, FURN_INK);
    }
  } else if (kind === 'tub') pen.rect({ x0: x0 + 8, y0: y0 + 8, x1: r.x1 - 8, y1: r.y1 - 8 }, 1.5, FURN_INK);
}

/** Dimension lines with extension lines, ticks and digits, along the top and left of the building and a chain below. */
export function drawDimensions(pen: Pen, b: LRect, walls: readonly LayoutWall[]): void {
  const off = 130;
  const tick = (p: Vec2): void => pen.line({ x: p.x - 14, y: p.y + 14 }, { x: p.x + 14, y: p.y - 14 }, 2, DIM_INK);
  const top = b.y0 - off;
  pen.line({ x: b.x0, y: top }, { x: b.x1, y: top }, 1.5, DIM_INK);
  for (const x of [b.x0, b.x1]) {
    pen.line({ x, y: b.y0 - 25 }, { x, y: top - 25 }, 1, DIM_INK);
    tick({ x, y: top });
  }
  pen.word((b.x0 + b.x1) / 2 - 60, top - 45, 24, 5, DIM_INK);
  const left = b.x0 - off;
  pen.line({ x: left, y: b.y0 }, { x: left, y: b.y1 }, 1.5, DIM_INK);
  for (const y of [b.y0, b.y1]) {
    pen.line({ x: b.x0 - 25, y }, { x: left - 25, y }, 1, DIM_INK);
    tick({ x: left, y });
  }
  pen.word(left - 150, (b.y0 + b.y1) / 2, 24, 4, DIM_INK);

  // chain along the top: every x where a vertical exterior wall meets the top edge
  const cuts = [
    ...new Set(
      walls
        .filter((w) => w.kind !== 'chamfer')
        .flatMap((w) => [w.a, w.b])
        .filter((p) => Math.abs(p.y - b.y0) < 1)
        .map((p) => p.x),
    ),
  ].sort((p, q) => p - q);
  const chain = b.y0 - off / 2;
  if (cuts.length > 1) {
    pen.line({ x: cuts[0] as number, y: chain }, { x: cuts[cuts.length - 1] as number, y: chain }, 1.5, DIM_INK);
    cuts.forEach((x, i) => {
      tick({ x, y: chain });
      if (i + 1 < cuts.length) pen.word((x + (cuts[i + 1] as number)) / 2 - 45, chain - 36, 20, 4, DIM_INK);
    });
  }
}

/** Legend/title block with frame, text lines, scale bar and a north arrow. */
export function drawTitleBlock(pen: Pen, r: LRect): void {
  pen.rect(r, 3, INK);
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  pen.line({ x: r.x0, y: r.y0 + h * 0.4 }, { x: r.x1, y: r.y0 + h * 0.4 }, 2, INK);
  pen.line({ x: r.x0 + w * 0.62, y: r.y0 + h * 0.4 }, { x: r.x0 + w * 0.62, y: r.y1 }, 2, INK);
  pen.word(r.x0 + 25, r.y0 + 25, 36, 12, INK);
  pen.word(r.x0 + 25, r.y0 + 25 + 52, 22, 20, DIM_INK);
  for (let i = 0; i < 3; i++) pen.word(r.x0 + 25, r.y0 + h * 0.4 + 25 + i * 38, 20, 14, DIM_INK);
  const sx = r.x0 + w * 0.62 + 25;
  const sy = r.y0 + h * 0.4 + 70;
  pen.line({ x: sx, y: sy }, { x: sx + 100, y: sy }, 2, INK);
  pen.line({ x: sx, y: sy - 8 }, { x: sx, y: sy + 8 }, 2, INK);
  pen.line({ x: sx + 100, y: sy - 8 }, { x: sx + 100, y: sy + 8 }, 2, INK);
  pen.word(sx, sy + 20, 20, 5, DIM_INK);
  const c = { x: r.x1 - 60, y: r.y1 - 70 };
  pen.circle(c, 32, 2, INK);
  pen.poly(
    [
      { x: c.x, y: c.y - 50 },
      { x: c.x - 14, y: c.y },
      { x: c.x + 14, y: c.y },
    ],
    2,
    INK,
    true,
  );
}
