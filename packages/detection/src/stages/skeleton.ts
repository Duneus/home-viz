import { components } from '../morph/components';
import type { FloatField, Mask } from '../types';
import { thicknessFromDt } from './thickness';

/** Padded working copy: one background pixel on every side so neighbour access never branches on the border. */
export interface Padded {
  p: Uint8Array;
  stride: number;
  width: number;
  height: number;
  /** neighbour offsets in the Zhang-Suen order P2..P9 (N, NE, E, SE, S, SW, W, NW) */
  nb: Int32Array;
}

export function pad(m: Mask): Padded {
  const stride = m.width + 2;
  const p = new Uint8Array(stride * (m.height + 2));
  for (let y = 0; y < m.height; y++) {
    const src = y * m.width;
    const dst = (y + 1) * stride + 1;
    for (let x = 0; x < m.width; x++) p[dst + x] = m.data[src + x] === 1 ? 1 : 0;
  }
  return { p, stride, width: m.width, height: m.height, nb: neighbourOffsets(stride) };
}

export function unpad(pd: Padded): Mask {
  const data = new Uint8Array(pd.width * pd.height);
  for (let y = 0; y < pd.height; y++) {
    const src = (y + 1) * pd.stride + 1;
    for (let x = 0; x < pd.width; x++) data[y * pd.width + x] = pd.p[src + x] as number;
  }
  return { width: pd.width, height: pd.height, data };
}

export const neighbourOffsets = (s: number): Int32Array => Int32Array.of(-s, -s + 1, 1, s + 1, s, s - 1, -1, -s - 1);

/** Number of 8-neighbours that are set (B) and of 0 -> 1 transitions walking around the ring (A). */
export function ringCounts(p: Uint8Array, i: number, nb: Int32Array): { b: number; a: number } {
  let b = 0;
  let a = 0;
  let prev = p[i + (nb[7] as number)] as number;
  for (let k = 0; k < 8; k++) {
    const v = p[i + (nb[k] as number)] as number;
    b += v;
    if (prev === 0 && v === 1) a++;
    prev = v;
  }
  return { b, a };
}

/**
 * Zhang-Suen thinning driven by a candidate list: only boundary pixels (and neighbours of pixels deleted in the
 * previous sub-iteration) are ever examined, so the cost follows the wall perimeter rather than the image area.
 * A final pass removes the redundant corner pixels of 4-connected staircases so that the result is 1 px thin.
 */
export function skeletonize(m: Mask): Mask {
  const pd = pad(m);
  const { p, nb } = pd;
  const inList = new Uint8Array(p.length);
  let cand: number[] = [];
  const add = (i: number): void => {
    if (!inList[i] && p[i] === 1) {
      inList[i] = 1;
      cand.push(i);
    }
  };
  for (let y = 0; y < pd.height; y++) {
    for (let x = 0; x < pd.width; x++) {
      const i = (y + 1) * pd.stride + x + 1;
      if (p[i] !== 1) continue;
      for (let k = 0; k < 8; k++) {
        if (p[i + (nb[k] as number)] === 0) {
          add(i);
          break;
        }
      }
    }
  }

  const doomed: number[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      doomed.length = 0;
      for (const i of cand) {
        if (p[i] !== 1) continue;
        const n = p[i + (nb[0] as number)] as number;
        const ne = p[i + (nb[1] as number)] as number;
        const e = p[i + (nb[2] as number)] as number;
        const se = p[i + (nb[3] as number)] as number;
        const s = p[i + (nb[4] as number)] as number;
        const sw = p[i + (nb[5] as number)] as number;
        const w = p[i + (nb[6] as number)] as number;
        const nw = p[i + (nb[7] as number)] as number;
        const b = n + ne + e + se + s + sw + w + nw;
        if (b < 2 || b > 6) continue;
        const a =
          (n === 0 && ne === 1 ? 1 : 0) +
          (ne === 0 && e === 1 ? 1 : 0) +
          (e === 0 && se === 1 ? 1 : 0) +
          (se === 0 && s === 1 ? 1 : 0) +
          (s === 0 && sw === 1 ? 1 : 0) +
          (sw === 0 && w === 1 ? 1 : 0) +
          (w === 0 && nw === 1 ? 1 : 0) +
          (nw === 0 && n === 1 ? 1 : 0);
        if (a !== 1) continue;
        if (step === 0 ? n * e * s === 0 && e * s * w === 0 : n * e * w === 0 && n * s * w === 0) doomed.push(i);
      }
      if (doomed.length === 0) continue;
      changed = true;
      for (const i of doomed) p[i] = 0;
      const next: number[] = [];
      for (const i of cand) {
        if (p[i] === 1) next.push(i);
        else inList[i] = 0;
      }
      cand = next;
      for (const i of doomed) {
        inList[i] = 0;
        for (let k = 0; k < 8; k++) add(i + (nb[k] as number));
      }
    }
  }

  removeStaircaseCorners(pd);
  const skel = unpad(pd);
  keepEveryComponent(m, skel);
  return skel;
}

/**
 * Zhang-Suen can erase a small blob completely (even-sized squares, slightly irregular blobs). A component must keep
 * at least one skeleton pixel, so the pixel closest to the centroid of each vanished component is restored.
 */
function keepEveryComponent(m: Mask, skel: Mask): void {
  const { labels, count, bbox } = components(m);
  if (count === 0) return;
  const has = new Uint8Array(count);
  for (let i = 0; i < skel.data.length; i++) {
    if (skel.data[i] === 1) has[labels[i] as number] = 1;
  }
  for (let k = 0; k < count; k++) {
    if (has[k]) continue;
    const b = bbox[k] as { x: number; y: number; width: number; height: number };
    const cx = b.x + (b.width - 1) / 2;
    const cy = b.y + (b.height - 1) / 2;
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let y = b.y; y < b.y + b.height; y++) {
      for (let x = b.x; x < b.x + b.width; x++) {
        const i = y * m.width + x;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (labels[i] === k && d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    if (best >= 0) skel.data[best] = 1;
  }
}

/** A pixel with exactly two set neighbours that touch each other is redundant for 8-connectivity. */
function removeStaircaseCorners(pd: Padded): void {
  const { p, nb } = pd;
  for (let pass = 0; pass < 2; pass++) {
    let removed = false;
    for (let y = 0; y < pd.height; y++) {
      for (let x = 0; x < pd.width; x++) {
        const i = (y + 1) * pd.stride + x + 1;
        if (p[i] !== 1) continue;
        let first = -1;
        let second = -1;
        let count = 0;
        for (let k = 0; k < 8 && count <= 2; k++) {
          if (p[i + (nb[k] as number)] === 1) {
            count++;
            if (first < 0) first = k;
            else second = k;
          }
        }
        if (count !== 2) continue;
        const gap = second - first;
        // ring-adjacent neighbours (gap 1 or 7), or N/E-type pairs two steps apart that are themselves touching
        if (gap === 1 || gap === 7 || (gap === 2 && first % 2 === 0) || (gap === 6 && first === 0)) {
          p[i] = 0;
          removed = true;
        }
      }
    }
    if (!removed) break;
  }
}

/**
 * Removes branches that end in a junction (end -> junction paths) and are shorter than `minLengthPx`. With `dt`
 * (the distance transform of the mask the skeleton came from) the limit of a branch is also capped at 1.5 x its own
 * thickness (median of 2 x DT along it): the spur of a convex corner of a band W wide is about 0.65 W long and runs
 * through DT values below W / 2, while a real stub wall of a thin partition meeting a thick one is long compared
 * with its own thickness, whatever the thickest wall of the plan is. Isolated skeleton components are never removed
 * here. Runs until stable (max 4 passes) because removing a spur can expose another.
 */
export function pruneSpurs(skel: Mask, minLengthPx: number, dt?: FloatField): Mask {
  const pd = pad(skel);
  if (minLengthPx > 1) {
    for (let pass = 0; pass < 4; pass++) if (!pruneOnce(pd, minLengthPx, dt)) break;
  }
  return unpad(pd);
}

function pruneOnce(pd: Padded, minLen: number, dt?: FloatField): boolean {
  const { p, nb } = pd;
  const mark = new Uint8Array(p.length);
  let removedAny = false;
  const ends: number[] = [];
  for (let y = 0; y < pd.height; y++) {
    for (let x = 0; x < pd.width; x++) {
      const i = (y + 1) * pd.stride + x + 1;
      if (p[i] === 1 && ringCounts(p, i, nb).b === 1) ends.push(i);
    }
  }
  for (const e of ends) {
    if (p[e] !== 1) continue;
    const path: number[] = [e];
    mark[e] = 1;
    let cur = e;
    let reachedJunction = false;
    while (path.length < minLen) {
      let next = -1;
      let unvisited = 0;
      for (let k = 0; k < 8; k++) {
        const q = cur + (nb[k] as number);
        if (p[q] === 1 && !mark[q]) {
          unvisited++;
          if (next < 0 || k % 2 === 0) next = q;
        }
      }
      if (unvisited === 0) break;
      const { a } = ringCounts(p, next, nb);
      if (a >= 3) {
        reachedJunction = true;
        break;
      }
      mark[next] = 1;
      path.push(next);
      cur = next;
    }
    if (reachedJunction && path.length < Math.min(minLen, dt ? 1.5 * localThickness(pd, path, dt) : minLen)) {
      for (const q of path) p[q] = 0;
      removedAny = true;
    }
    for (const q of path) mark[q] = 0;
  }
  return removedAny;
}

/** Thickness (px) of a skeleton path: the median of 2 x DT along it. */
function localThickness(pd: Padded, path: number[], dt: FloatField): number {
  const v = path
    .map((i) => {
      const x = (i % pd.stride) - 1;
      const y = Math.floor(i / pd.stride) - 1;
      return thicknessFromDt(dt.data[y * dt.width + x] as number);
    })
    .sort((a, b) => a - b);
  return v[v.length >> 1] as number;
}
