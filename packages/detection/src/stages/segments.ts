import type { Vec2 } from '@hvm/domain';
import type { FloatField, Mask } from '../types';
import { dist, len, rdpIndices, sub, unit } from './geom';
import { thicknessFromDt } from './thickness';
import type { Polyline } from './trace';

export interface RawSegment {
  id: number; // stable across merge/join/prune (new ids for fused segments)
  a: Vec2;
  b: Vec2;
  thicknessPx: number;
  thicknessCv: number;
  support: number;
}

/** Snap tolerance to theta0 + k * 90 degrees (§4.3 4). */
export const REGULARIZE_DEG = 3;
const RDP_EPS_FACTOR = 0.4;

const median = (v: number[]): number => {
  const s = v.slice().sort((x, y) => x - y);
  return s.length === 0 ? 0 : (s[s.length >> 1] as number);
};

/** Foreground share of the segment's rectangle, sampled every px along and at 5 positions across (+-0.4 t). */
export function segmentSupport(a: Vec2, b: Vec2, thicknessPx: number, mask: Mask): number {
  const l = dist(a, b);
  const d = unit(sub(b, a));
  const n = { x: -d.y, y: d.x };
  const steps = Math.max(1, Math.ceil(l));
  const across = [-0.4, -0.2, 0, 0.2, 0.4];
  let hit = 0;
  let total = 0;
  for (let s = 0; s <= steps; s++) {
    const px = a.x + (d.x * l * s) / steps;
    const py = a.y + (d.y * l * s) / steps;
    for (const c of across) {
      const x = Math.floor(px + n.x * c * thicknessPx);
      const y = Math.floor(py + n.y * c * thicknessPx);
      total++;
      if (x >= 0 && y >= 0 && x < mask.width && y < mask.height && mask.data[y * mask.width + x] === 1) hit++;
    }
  }
  return total > 0 ? hit / total : 0;
}

/**
 * Refines theta0 from the skeleton itself: the length-weighted median direction of the long straight pieces
 * (>= 12 T) within 5 degrees of the gradient estimate, averaged with the pieces within 1 degree of that median.
 * Gradient histograms cannot see the skew of hard 1-bit edges; long pieces can (their angle error is about
 * 1 px / length). Falls back to `theta0Deg` when there is no such piece.
 */
export function refineOrientation(lines: Polyline[], theta0Deg: number, T: number): number {
  const rels: Array<{ rel: number; w: number }> = [];
  for (const line of lines) {
    const idx = rdpIndices(line.points, RDP_EPS_FACTOR * T);
    for (let k = 0; k + 1 < idx.length; k++) {
      const a = line.points[idx[k] as number] as Vec2;
      const b = line.points[idx[k + 1] as number] as Vec2;
      const l = dist(a, b);
      if (l < 12 * T) continue;
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const rel = ((((angle - theta0Deg + 45) % 90) + 90) % 90) - 45;
      if (Math.abs(rel) <= 5) rels.push({ rel, w: l });
    }
  }
  if (rels.length === 0) return theta0Deg;
  rels.sort((x, y) => x.rel - y.rel);
  const total = rels.reduce((s, r) => s + r.w, 0);
  let acc = 0;
  let med = 0;
  for (const r of rels) {
    acc += r.w;
    if (acc >= total / 2) {
      med = r.rel;
      break;
    }
  }
  let num = 0;
  let den = 0;
  for (const r of rels) {
    if (Math.abs(r.rel - med) <= 1) {
      num += r.rel * r.w;
      den += r.w;
    }
  }
  return (((theta0Deg + num / den) % 90) + 90) % 90;
}

/** Total least squares line through the points (centroid + unit direction); null for fewer than 6 points. */
function fitLine(pts: Vec2[]): { c: Vec2; d: Vec2 } | null {
  if (pts.length < 6) return null;
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of pts) {
    sxx += (p.x - cx) ** 2;
    sxy += (p.x - cx) * (p.y - cy);
    syy += (p.y - cy) ** 2;
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { c: { x: cx, y: cy }, d: { x: Math.cos(ang), y: Math.sin(ang) } };
}

/** Moves `from` along `dir` while the mask stays foreground, at most `maxLen` px. */
function extendInMask(from: Vec2, dir: Vec2, maxLen: number, mask: Mask): Vec2 {
  let best = from;
  for (let s = 1; s <= Math.ceil(maxLen); s++) {
    const q = { x: from.x + dir.x * Math.min(s, maxLen), y: from.y + dir.y * Math.min(s, maxLen) };
    const x = Math.floor(q.x);
    const y = Math.floor(q.y);
    if (x < 0 || y < 0 || x >= mask.width || y >= mask.height || mask.data[y * mask.width + x] !== 1) break;
    best = q;
  }
  return best;
}

/**
 * §4.3 3-6. Each polyline is simplified with RDP (epsilon 0.4 T); every piece within +-3 degrees of
 * theta0 + k * 90 degrees is re-fitted to that exact direction through its mean offset; thickness is the median of
 * 2 x DT along the piece (interior samples only) and pieces thicker than the maximum are dropped, not clamped;
 * free skeleton ends are extended by T/2 as far as the mask allows (skeletons stop about T/2 short).
 */
export function extractSegments(
  lines: Polyline[],
  dt: FloatField,
  wallMask: Mask,
  o: { T: number; theta0Deg: number; maxThicknessPx: number },
): RawSegment[] {
  const out: RawSegment[] = [];
  let nextId = 1;
  const dtAt = (p: Vec2): number => {
    const x = Math.min(dt.width - 1, Math.max(0, Math.floor(p.x)));
    const y = Math.min(dt.height - 1, Math.max(0, Math.floor(p.y)));
    return dt.data[y * dt.width + x] as number;
  };
  for (const line of lines) {
    const pts = line.points;
    if (pts.length < 2) continue;
    const idx = rdpIndices(pts, RDP_EPS_FACTOR * o.T);
    // The skeleton of a band that runs into another band bends near the junction (the medial axes of the two bands
    // blend over about one thickness). A piece shorter than T between a junction and the next bend is that knee, not
    // a wall: drop it and let the join stage re-attach the remaining piece to the host.
    const junctionStart = line.free?.start === false;
    const junctionEnd = line.free?.end === false;
    const pieceLen = (a: number, b: number): number =>
      dist(pts[idx[a] as number] as Vec2, pts[idx[b] as number] as Vec2);
    if (junctionStart && idx.length > 2 && pieceLen(0, 1) < o.T) idx.shift();
    if (junctionEnd && idx.length > 2 && pieceLen(idx.length - 2, idx.length - 1) < o.T) idx.pop();
    for (let k = 0; k + 1 < idx.length; k++) {
      const i0 = idx[k] as number;
      const i1 = idx[k + 1] as number;
      const piece = pts.slice(i0, i1 + 1);
      let a = pts[i0] as Vec2;
      let b = pts[i1] as Vec2;
      if (dist(a, b) < 1) continue;

      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const rel = ((((angle - o.theta0Deg + 45) % 90) + 90) % 90) - 45;
      if (Math.abs(rel) <= REGULARIZE_DEG) {
        const rad = ((angle - rel) * Math.PI) / 180;
        const d = { x: Math.cos(rad), y: Math.sin(rad) };
        const n = { x: -d.y, y: d.x };
        let off = 0;
        for (const q of piece) off += n.x * q.x + n.y * q.y;
        off /= piece.length;
        const snap = (p: Vec2): Vec2 => {
          const e = n.x * p.x + n.y * p.y - off;
          return { x: p.x - n.x * e, y: p.y - n.y * e };
        };
        a = snap(a);
        b = snap(b);
      } else if (dist(a, b) >= 4 * o.T) {
        // oblique piece: least-squares line through the skeleton points away from the ends, where the knees of a
        // junction bend the endpoints sideways; the endpoints are then projected onto that line
        const fit = fitLine(piece.filter((q) => dist(q, a) >= 0.75 * o.T && dist(q, b) >= 0.75 * o.T));
        if (fit) {
          const project = (p: Vec2): Vec2 => {
            const t = (p.x - fit.c.x) * fit.d.x + (p.y - fit.c.y) * fit.d.y;
            return { x: fit.c.x + fit.d.x * t, y: fit.c.y + fit.d.y * t };
          };
          a = project(a);
          b = project(b);
        }
      }

      const margin = Math.min(0.75 * o.T, (piece.length - 1) / 3);
      const inner = piece.filter((q) => dist(q, pts[i0] as Vec2) >= margin && dist(q, pts[i1] as Vec2) >= margin);
      const sample = (inner.length >= 3 ? inner : piece).map((q) => thicknessFromDt(dtAt(q)));
      const thickness = median(sample);
      if (thickness > o.maxThicknessPx || thickness <= 0) continue;
      let mean = 0;
      for (const v of sample) mean += v;
      mean /= sample.length;
      let variance = 0;
      for (const v of sample) variance += (v - mean) ** 2;
      const cv = mean > 0 ? Math.sqrt(variance / sample.length) / mean : 0;

      const dir = unit(sub(b, a));
      const freeStart = i0 === 0 && (line.free?.start ?? true);
      const freeEnd = i1 === pts.length - 1 && (line.free?.end ?? true);
      if (freeStart) a = extendInMask(a, { x: -dir.x, y: -dir.y }, o.T / 2, wallMask);
      if (freeEnd) b = extendInMask(b, dir, o.T / 2, wallMask);
      if (len(sub(b, a)) < 1) continue;

      out.push({
        id: nextId++,
        a,
        b,
        thicknessPx: thickness,
        thicknessCv: cv,
        support: segmentSupport(a, b, thickness, wallMask),
      });
    }
  }
  return out;
}
