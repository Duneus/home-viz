import type { Layer } from '../types';

const MIN_SPACING_PX = 10;
const MAJOR_EVERY = 5;
const MAX_LINES = 4000;

/** Spacing (cm) actually drawn: the base grid, multiplied by 5 until the lines are at least 10 px apart. */
export function visibleGridSpacing(baseCm: number, pxPerCm: number): number {
  let step = baseCm;
  while (step * pxPerCm < MIN_SPACING_PX) step *= MAJOR_EVERY;
  return step;
}

/** The snap grid (G, 5 cm): thin lines, every fifth one stronger. Drawn under the walls. */
export const gridLayer: Layer = {
  id: 'grid',
  target: 'raster',
  draw({ ctx, vp, input }) {
    if (!input.gridCm) return;
    const step = visibleGridSpacing(input.gridCm, vp.pxPerCm);
    const { min, max } = vp.visibleWorld();
    const i0 = Math.floor(min.x / step);
    const i1 = Math.ceil(max.x / step);
    const j0 = Math.floor(min.y / step);
    const j1 = Math.ceil(max.y / step);
    if (i1 - i0 + (j1 - j0) > MAX_LINES) return;
    ctx.lineWidth = 1;
    const stroke = (major: boolean, trace: () => void) => {
      ctx.strokeStyle = major ? 'rgb(31 35 40 / 16%)' : 'rgb(31 35 40 / 7%)';
      ctx.beginPath();
      trace();
      ctx.stroke();
    };
    for (let i = i0; i <= i1; i++) {
      const x = Math.round(vp.worldToScreen({ x: i * step, y: 0 }).x) + 0.5;
      stroke(i % MAJOR_EVERY === 0, () => {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, vp.heightCss);
      });
    }
    for (let j = j0; j <= j1; j++) {
      const y = Math.round(vp.worldToScreen({ x: 0, y: j * step }).y) + 0.5;
      stroke(j % MAJOR_EVERY === 0, () => {
        ctx.moveTo(0, y);
        ctx.lineTo(vp.widthCss, y);
      });
    }
  },
};
