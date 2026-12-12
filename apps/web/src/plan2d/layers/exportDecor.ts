import { doorSwing, footprintCorners, legendNumbering, type Placement, planExportBounds, type Vec2 } from '@hvm/domain';
import { PLAN_COLORS } from '../draw';
import { layoutPlacements } from '../hit';
import type { Ctx2D, Layer, PlanRenderInput, RenderContext } from '../types';

/**
 * Layout of an exported picture, in "export units": the plan is drawn at exactly 1 unit per cm, and the picture is
 * rendered at 1, 2 or 4 device pixels per unit (R-63). Around the plan sit a title strip, a footer with the scale bar
 * and, when asked for, the numbered legend.
 */
export const DECOR_MARGIN = 16;
const HEADER = 48;
const FOOTER = 44;
const LEGEND_GAP = 20;
const ROW = 22;
const LEGEND_TITLE = 28;
const SWATCH = 12;
const NUMBER_COLUMN = 30;
/** Legend columns wrap so the legend is about as tall as the plan, but at least this tall. */
const LEGEND_MIN_HEIGHT = 360;
const NAME_LIMIT = 28;
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const TEXT = '#1b2127';

export interface LegendLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  rowsPerColumn: number;
  columnWidth: number;
  entries: { n: number; placement: Placement; text: string }[];
}

export interface DecorLayout {
  width: number;
  height: number;
  /** Where the plan bounds land. */
  plan: { x: number; y: number; width: number; height: number };
  legend: LegendLayout | null;
}

/** R-63: walls and items plus 50 cm (the whole plan without walls). */
export function exportBounds(input: PlanRenderInput): { min: Vec2; max: Vec2 } {
  const raster = input.raster;
  const rasterWorld =
    raster && input.cmPerPx !== null
      ? { widthCm: raster.widthPx * input.cmPerPx, heightCm: raster.heightPx * input.cmPerPx }
      : null;
  const bounds = planExportBounds(input.geometry, layoutPlacements(input), rasterWorld);
  // The swing arcs of confirmed doors are drawn too, and may reach beyond the walls (an entrance door).
  const margin = 5;
  for (const opening of Object.values(input.doc.openings)) {
    const wall = input.doc.walls[opening.wallId];
    if (opening.type !== 'door' || opening.status !== 'confirmed' || !wall || !input.geometry.solids[wall.id]) continue;
    for (const p of doorSwing(input.geometry, wall, opening).sector) {
      bounds.min.x = Math.min(bounds.min.x, p.x - margin);
      bounds.min.y = Math.min(bounds.min.y, p.y - margin);
      bounds.max.x = Math.max(bounds.max.x, p.x + margin);
      bounds.max.y = Math.max(bounds.max.y, p.y + margin);
    }
  }
  return bounds;
}

const shortName = (name: string): string => (name.length > NAME_LIMIT ? `${name.slice(0, NAME_LIMIT - 1)}…` : name);
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Sizes of everything around the plan. `ctx` only measures text. */
export function decorLayout(ctx: Ctx2D, input: PlanRenderInput): DecorLayout {
  const decor = input.decor;
  const { min, max } = exportBounds(input);
  const planWidth = max.x - min.x;
  const planHeight = max.y - min.y;
  const top = decor?.title != null ? HEADER : DECOR_MARGIN;
  const bottom = decor?.scaleBar ? FOOTER : DECOR_MARGIN;
  const plan = { x: DECOR_MARGIN, y: top, width: planWidth, height: planHeight };

  let legend: LegendLayout | null = null;
  const placements = layoutPlacements(input);
  if (decor?.legend && placements.length > 0) {
    const numbers = legendNumbering(placements);
    const entries = [...placements]
      .map((placement) => ({
        n: numbers.get(placement.id) ?? 0,
        placement,
        text: `${shortName(placement.name)}  ${round1(placement.widthCm)} × ${round1(placement.depthCm)}`,
      }))
      .sort((a, b) => a.n - b.n);
    ctx.save();
    ctx.font = `12px ${FONT}`;
    const textWidth = Math.max(...entries.map((e) => ctx.measureText(e.text).width));
    ctx.restore();
    const columnWidth = Math.ceil(NUMBER_COLUMN + SWATCH + 8 + textWidth + 16);
    const rowsPerColumn = Math.max(
      1,
      Math.min(entries.length, Math.floor((Math.max(planHeight, LEGEND_MIN_HEIGHT) - LEGEND_TITLE) / ROW)),
    );
    const columns = Math.ceil(entries.length / rowsPerColumn);
    legend = {
      x: plan.x + planWidth + LEGEND_GAP,
      y: plan.y,
      width: columns * columnWidth,
      height: LEGEND_TITLE + rowsPerColumn * ROW,
      rowsPerColumn,
      columnWidth,
      entries,
    };
  }
  const contentHeight = Math.max(planHeight, legend?.height ?? 0);
  const width = plan.x + planWidth + (legend ? LEGEND_GAP + legend.width : 0) + DECOR_MARGIN;
  return { width, height: top + contentHeight + bottom, plan, legend };
}

function badge(ctx: Ctx2D, at: Vec2, text: string): void {
  ctx.beginPath();
  ctx.arc(at.x, at.y, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PLAN_COLORS.accent;
  ctx.stroke();
  ctx.fillStyle = TEXT;
  ctx.font = `700 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, at.x, at.y + 0.5);
}

function drawBadges(rc: RenderContext, numbers: ReadonlyMap<string, number>): void {
  const { ctx, vp, input } = rc;
  for (const p of layoutPlacements(input)) {
    const n = numbers.get(p.id);
    if (n === undefined) continue;
    const corners = footprintCorners(p, p).map((c) => vp.worldToScreen(c));
    const topmost = corners.reduce((a, b) => (b.y < a.y - 1e-6 || (Math.abs(b.y - a.y) < 1e-6 && b.x < a.x) ? b : a));
    const centre = vp.worldToScreen({ x: p.xCm, y: p.yCm });
    const dx = centre.x - topmost.x;
    const dy = centre.y - topmost.y;
    const length = Math.hypot(dx, dy) || 1;
    badge(ctx, { x: topmost.x + (dx / length) * 11, y: topmost.y + (dy / length) * 11 }, String(n));
  }
}

function drawLegend(ctx: Ctx2D, legend: LegendLayout): void {
  ctx.fillStyle = TEXT;
  ctx.font = `700 13px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Items', legend.x, legend.y + LEGEND_TITLE / 2);
  legend.entries.forEach(({ n, placement, text }, i) => {
    const column = Math.floor(i / legend.rowsPerColumn);
    const row = i % legend.rowsPerColumn;
    const x = legend.x + column * legend.columnWidth;
    const y = legend.y + LEGEND_TITLE + row * ROW + ROW / 2;
    ctx.font = `700 12px ${FONT}`;
    ctx.fillStyle = PLAN_COLORS.accent;
    ctx.fillText(String(n), x, y);
    ctx.fillStyle = placement.color;
    ctx.fillRect(x + NUMBER_COLUMN, y - SWATCH / 2, SWATCH, SWATCH);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgb(31 35 40 / 45%)';
    ctx.strokeRect(x + NUMBER_COLUMN + 0.5, y - SWATCH / 2 + 0.5, SWATCH - 1, SWATCH - 1);
    ctx.font = `12px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(text, x + NUMBER_COLUMN + SWATCH + 8, y);
  });
}

function drawScaleBar(ctx: Ctx2D, x: number, y: number): void {
  ctx.lineWidth = 2;
  ctx.strokeStyle = TEXT;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + 100, y);
  ctx.moveTo(x, y - 5);
  ctx.lineTo(x, y + 5);
  ctx.moveTo(x + 100, y - 5);
  ctx.lineTo(x + 100, y + 5);
  ctx.stroke();
  ctx.fillStyle = TEXT;
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('1 m', x + 108, y);
}

/**
 * Export decoration (R-63, A§7.11): title, 1 m scale bar and the numbered legend, with matching number badges on the
 * items. Painted last; it first whites out the margins, because the plan image and the walls are drawn without a clip.
 * Only active when the render input has `decor` (exports), where the viewport maps the plan bounds to `decorLayout`.
 */
export const exportDecorLayer: Layer = {
  id: 'exportDecor',
  target: 'scene',
  draw(rc) {
    const { ctx, input } = rc;
    const decor = input.decor;
    if (!decor) return;
    const layout = decorLayout(ctx, input);
    const { plan } = layout;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, layout.width, plan.y);
    ctx.fillRect(0, plan.y + plan.height, layout.width, layout.height - plan.y - plan.height);
    ctx.fillRect(0, plan.y, plan.x, plan.height);
    ctx.fillRect(plan.x + plan.width, plan.y, layout.width - plan.x - plan.width, plan.height);

    if (decor.title !== null) {
      ctx.fillStyle = TEXT;
      ctx.font = `700 18px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(decor.title, DECOR_MARGIN, plan.y / 2, layout.width - 2 * DECOR_MARGIN);
    }
    if (decor.scaleBar) drawScaleBar(ctx, plan.x, plan.y + plan.height + FOOTER / 2);
    if (layout.legend) {
      const numbers = new Map(layout.legend.entries.map((e) => [e.placement.id, e.n]));
      drawBadges(rc, numbers);
      drawLegend(ctx, layout.legend);
    }
  },
};
