import type { RectPx } from '@hvm/domain';
import type { Mask } from '../types';

/**
 * 8-connected components of the foreground. `labels` is -1 on background and the component index (0..count-1)
 * elsewhere; `bbox[k]` (inclusive extent) and `area[k]` describe component k.
 */
export function components(m: Mask): { labels: Int32Array; count: number; bbox: RectPx[]; area: number[] } {
  const { width: w, height: h, data } = m;
  const labels = new Int32Array(w * h).fill(-1);
  const bbox: RectPx[] = [];
  const area: number[] = [];
  let stack: Int32Array | null = null;
  for (let start = 0; start < data.length; start++) {
    if (data[start] !== 1 || (labels[start] as number) >= 0) continue;
    stack ??= new Int32Array(w * h);
    const id = area.length;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = id;
    let count = 0;
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    while (sp > 0) {
      const p = stack[--sp] as number;
      const y = (p / w) | 0;
      const x = p - y * w;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (data[q] === 1 && (labels[q] as number) < 0) {
            labels[q] = id;
            stack[sp++] = q;
          }
        }
      }
    }
    area.push(count);
    bbox.push({ x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 });
  }
  return { labels, count: area.length, bbox, area };
}
