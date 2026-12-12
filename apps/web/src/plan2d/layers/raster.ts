import type { RasterHandle } from '../../store/store';
import type { Layer, RenderContext } from '../types';

/** At or above this zoom the full-resolution bitmap is drawn, below it the overview (A§7.6). */
export const OVERVIEW_BELOW_ZOOM = 0.25;
/** Above this zoom individual raster pixels are visible, so smoothing is switched off. */
const PIXELATED_ABOVE_ZOOM = 4;

/** Draws the visible source rectangle of the full-resolution bitmap (or of each tile it touches). */
function drawFull(rc: RenderContext, raster: RasterHandle): void {
  const { ctx, vp } = rc;
  const { zoom, cx, cy } = vp.cam;
  const u0 = Math.max(0, cx - vp.widthCss / 2 / zoom);
  const v0 = Math.max(0, cy - vp.heightCss / 2 / zoom);
  const u1 = Math.min(raster.widthPx, cx + vp.widthCss / 2 / zoom);
  const v1 = Math.min(raster.heightPx, cy + vp.heightCss / 2 / zoom);
  if (u1 <= u0 || v1 <= v0) return;
  const screen = (u: number, v: number) => ({
    x: (u - cx) * zoom + vp.widthCss / 2,
    y: (v - cy) * zoom + vp.heightCss / 2,
  });

  if (raster.full.kind === 'single') {
    const a = screen(u0, v0);
    ctx.drawImage(raster.full.bitmap, u0, v0, u1 - u0, v1 - v0, a.x, a.y, (u1 - u0) * zoom, (v1 - v0) * zoom);
    return;
  }
  const { tileSize, tiles } = raster.full;
  for (const t of tiles) {
    const tu0 = Math.max(u0, t.col * tileSize);
    const tv0 = Math.max(v0, t.row * tileSize);
    const tu1 = Math.min(u1, t.col * tileSize + t.bitmap.width);
    const tv1 = Math.min(v1, t.row * tileSize + t.bitmap.height);
    if (tu1 <= tu0 || tv1 <= tv0) continue;
    const a = screen(tu0, tv0);
    ctx.drawImage(
      t.bitmap,
      tu0 - t.col * tileSize,
      tv0 - t.row * tileSize,
      tu1 - tu0,
      tv1 - tv0,
      a.x,
      a.y,
      (tu1 - tu0) * zoom,
      (tv1 - tv0) * zoom,
    );
  }
}

function drawOverview(rc: RenderContext, raster: RasterHandle): void {
  const { ctx, vp } = rc;
  const { bitmap } = raster.overview;
  const a = vp.worldToScreen({ x: 0, y: 0 });
  const b = vp.worldToScreen({ x: raster.widthPx * vp.cmPerPx, y: raster.heightPx * vp.cmPerPx });
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, a.x, a.y, b.x - a.x, b.y - a.y);
}

/** Hatched stand-in of the raster's size for a plan file that is missing (plan §7). */
function drawPlaceholder(rc: RenderContext, size: { widthPx: number; heightPx: number }): void {
  const { ctx, vp } = rc;
  const a = vp.worldToScreen({ x: 0, y: 0 });
  const b = vp.worldToScreen({ x: size.widthPx * vp.cmPerPx, y: size.heightPx * vp.cmPerPx });
  const w = b.x - a.x;
  const h = b.y - a.y;
  ctx.save();
  ctx.beginPath();
  ctx.rect(a.x, a.y, w, h);
  ctx.clip();
  ctx.fillStyle = '#f1efea';
  ctx.fillRect(a.x, a.y, w, h);
  ctx.strokeStyle = '#d3cec4';
  ctx.lineWidth = 1;
  const gap = 18;
  ctx.beginPath();
  for (let d = -h; d < w; d += gap) {
    ctx.moveTo(a.x + d, a.y + h);
    ctx.lineTo(a.x + d + h, a.y);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#b9b3a7';
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(a.x, a.y, w, h);
  ctx.setLineDash([]);
  if (w > 200 && h > 60) {
    ctx.fillStyle = '#6b6f76';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Plan file missing', a.x + w / 2, a.y + h / 2);
  }
}

/** Plan image (incl. the hatched placeholder for a missing plan file). Repainted only when camera/opacity/raster change. */
export const rasterLayer: Layer = {
  id: 'raster',
  target: 'raster',
  draw(rc) {
    const { input, ctx, vp } = rc;
    if (input.planHidden || input.planOpacity <= 0) return;
    ctx.globalAlpha = Math.min(1, input.planOpacity);
    if (input.raster) {
      ctx.imageSmoothingEnabled = vp.cam.zoom < PIXELATED_ABOVE_ZOOM;
      ctx.imageSmoothingQuality = 'high';
      if (vp.cam.zoom >= OVERVIEW_BELOW_ZOOM) drawFull(rc, input.raster);
      else drawOverview(rc, input.raster);
    } else if (input.rasterPlaceholder) {
      drawPlaceholder(rc, input.rasterPlaceholder);
    }
  },
};
