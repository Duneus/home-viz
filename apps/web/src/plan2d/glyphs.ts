import { buildParts, type ItemSpec, type Part, type Placement, type Vec2 } from '@hvm/domain';
import { PLAN_COLORS } from './draw';
import type { Ctx2D } from './types';

/** What a glyph needs of an item; placements, library items and specs all fit (the pose defaults to "upright"). */
export type GlyphItem = Pick<ItemSpec, 'kind' | 'catalogType' | 'widthCm' | 'depthCm' | 'heightCm' | 'color' | 'name'> &
  Partial<Pick<Placement, 'rotationDeg' | 'locked'>>;

export interface GlyphStyle {
  /** Faded: shown in Plan setup, where items cannot be touched (R-27). */
  dimmed?: boolean;
  /** Red outline (a warning applies, R-50). */
  warned?: boolean;
  /** Name inside the footprint when it fits. Default true. */
  label?: boolean;
  /** Front tick (R-32) and lock icon. Default true; thumbnails turn them off. */
  marks?: boolean;
  /** The model file is missing: hatched box with a "Model file missing" tag, like the 3D placeholder. */
  missing?: boolean;
}

const OUTLINE = 'rgb(31 35 40 / 78%)';
const PART_EDGE = 'rgb(31 35 40 / 30%)';
const MISSING_RED = '#b4443c';

/** Parts of the last few hundred distinct item shapes: the layer draws every item on every frame. */
const partsCache = new Map<string, readonly Part[]>();
const PARTS_CACHE_LIMIT = 512;

function partsOf(item: GlyphItem): readonly Part[] {
  const key = `${item.kind}|${item.catalogType}|${item.widthCm}|${item.depthCm}|${item.heightCm}`;
  let parts = partsCache.get(key);
  if (!parts) {
    parts = buildParts(item);
    if (partsCache.size >= PARTS_CACHE_LIMIT) partsCache.clear();
    partsCache.set(key, parts);
  }
  return parts;
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** `#rrggbb` times `shade` (the part's brightness factor, 0.5-1.2) as a CSS colour. */
export function shadeColor(hex: string, shade: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${clamp255(((n >> 16) & 255) * shade)} ${clamp255(((n >> 8) & 255) * shade)} ${clamp255((n & 255) * shade)})`;
}

const topOf = (p: Part): number => p.center[1] + p.size[1] / 2;

function fitLabel(ctx: Ctx2D, text: string, maxWidth: number): string | null {
  for (const size of [12, 11, 10, 9]) {
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) return ctx.font;
  }
  return null;
}

function drawLock(ctx: Ctx2D, at: Vec2): void {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.beginPath();
  ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgb(255 255 255 / 92%)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(-3.5, -1, 7, 5.5);
  ctx.beginPath();
  ctx.arc(0, -1, 2.6, Math.PI, 0);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

/** Pale ground with diagonal red stripes, in the item's local frame (cm); `px` is one screen pixel in cm. */
function drawMissingBody(ctx: Ctx2D, hw: number, hd: number, px: number): void {
  ctx.fillStyle = '#fbf3f1';
  ctx.fillRect(-hw, -hd, hw * 2, hd * 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-hw, -hd, hw * 2, hd * 2);
  ctx.clip();
  ctx.strokeStyle = 'rgb(180 68 60 / 55%)';
  ctx.lineWidth = 1.5 * px;
  ctx.beginPath();
  const step = 9 * px;
  for (let x = -hw - hd * 2; x < hw + hd * 2; x += step) {
    ctx.moveTo(x, -hd);
    ctx.lineTo(x + hd * 2, hd);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * The 2D glyph (A§7.6): the top-down projection of `buildParts`, so 2D and 3D cannot disagree. Parts are painted back
 * to front by their top height in the item colour times the part's shade; model items are a plain rectangle. `center` is
 * the footprint centre in the context's pixels and `pxPerCm` the scale. Draws in screen space (line widths in px).
 */
export function drawItemGlyph(
  ctx: Ctx2D,
  item: GlyphItem,
  center: Vec2,
  pxPerCm: number,
  style: GlyphStyle = {},
): void {
  const { widthCm: w, depthCm: d } = item;
  const hw = w / 2;
  const hd = d / 2;
  const px = 1 / pxPerCm; // one screen pixel in item-local cm
  const rotationRad = ((item.rotationDeg ?? 0) * Math.PI) / 180;

  ctx.save();
  if (style.dimmed) ctx.globalAlpha *= 0.45;
  ctx.translate(center.x, center.y);
  ctx.rotate(rotationRad);
  ctx.scale(pxPerCm, pxPerCm);
  ctx.lineJoin = 'round';

  const parts = partsOf(item);
  if (style.missing) {
    drawMissingBody(ctx, hw, hd, px);
  } else if (parts.length === 0) {
    ctx.fillStyle = shadeColor(item.color, 1);
    ctx.fillRect(-hw, -hd, w, d);
  } else {
    ctx.lineWidth = px * 0.75;
    ctx.strokeStyle = PART_EDGE;
    for (const part of [...parts].sort((a, b) => topOf(a) - topOf(b))) {
      ctx.fillStyle = shadeColor(item.color, part.shade);
      const [cx, , cz] = part.center;
      const [sx, , sz] = part.size;
      if (part.shape === 'cylinder') {
        ctx.beginPath();
        ctx.ellipse(cx, cz, sx / 2, sz / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(cx - sx / 2, cz - sz / 2, sx, sz);
        ctx.strokeRect(cx - sx / 2, cz - sz / 2, sx, sz);
      }
    }
  }

  if (style.warned) {
    ctx.fillStyle = 'rgb(192 57 43 / 16%)';
    ctx.fillRect(-hw, -hd, w, d);
  }
  ctx.lineWidth = (style.warned ? 2.5 : 1.25) * px;
  ctx.strokeStyle = style.warned ? PLAN_COLORS.danger : style.missing ? MISSING_RED : OUTLINE;
  if (style.missing) ctx.setLineDash([5 * px, 3 * px]);
  ctx.strokeRect(-hw, -hd, w, d);
  ctx.setLineDash([]);

  const marks = style.marks !== false;
  if (marks) {
    // The front tick (R-32): from the middle of the front edge (+y) into the item.
    const tick = Math.min(12, Math.min(w, d) / 4);
    ctx.lineWidth = 2 * px;
    ctx.strokeStyle = OUTLINE;
    ctx.beginPath();
    ctx.moveTo(0, hd);
    ctx.lineTo(0, hd - tick);
    ctx.stroke();
  }
  ctx.restore();

  const screenW = w * pxPerCm;
  const screenD = d * pxPerCm;
  // The label stays horizontal, so it gets the footprint's horizontal extent.
  const across = Math.abs(Math.cos(rotationRad)) * screenW + Math.abs(Math.sin(rotationRad)) * screenD;
  if (style.label !== false && Math.min(screenW, screenD) > 22 && across > 56) {
    ctx.save();
    const font = fitLabel(ctx, item.name, across * 0.86);
    if (font) {
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgb(255 255 255 / 85%)';
      ctx.fillStyle = 'rgb(31 35 40)';
      if (style.dimmed) ctx.globalAlpha *= 0.45;
      const tag = style.missing && across > 100 && screenD > 36;
      const y = tag ? center.y - 7 : center.y;
      ctx.strokeText(item.name, center.x, y);
      ctx.fillText(item.name, center.x, y);
      if (tag) {
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillStyle = '#8f2f28';
        ctx.strokeText('Model file missing', center.x, center.y + 8);
        ctx.fillText('Model file missing', center.x, center.y + 8);
      }
    }
    ctx.restore();
  }

  if (marks && item.locked && Math.min(screenW, screenD) > 20) {
    // Inside the back-left corner, so it turns with the item and stays out of the label's way.
    const inset = { x: -screenW / 2 + 11, y: -screenD / 2 + 11 };
    const c = Math.cos(rotationRad);
    const s = Math.sin(rotationRad);
    drawLock(ctx, { x: center.x + inset.x * c - inset.y * s, y: center.y + inset.x * s + inset.y * c });
  }
}
