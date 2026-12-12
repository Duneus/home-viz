/**
 * Spike S2 (A§12): detection speed in JS. Times EDT, open/close, white top-hat and Zhang-Suen on a 4000 x 3000 mask.
 * Run: pnpm --filter @hvm/detection exec tsx tools/spike-s2.ts
 */

import { closeDisk, edt, erodeDisk, openDisk } from '../src/morph';
import { runDetection } from '../src/pipeline';
import { pruneSpurs, skeletonize } from '../src/stages/skeleton';
import { buildWallMask } from '../src/stages/wallMask';
import type { Mask } from '../src/types';

const W = 4000;
const H = 3000;
const CM = 1.5;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A multi-unit floor: a grid of rooms with 7 px (10 cm) partitions, 14 px outer walls, shaded blocks and clutter. */
function floorMask(dense: boolean): Mask {
  const data = new Uint8Array(W * H);
  const rnd = rng(7);
  const rect = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      data.fill(1, y * W + Math.max(0, x0), y * W + Math.min(W, x1));
    }
  };
  rect(200, 200, 3800, 214);
  rect(200, 2786, 3800, 2800);
  rect(200, 200, 214, 2800);
  rect(3786, 200, 3800, 2800);
  for (let x = 200 + 300; x < 3800; x += 300 + Math.floor(rnd() * 200)) rect(x, 200, x + 7, 2800);
  for (let y = 200 + 250; y < 2800; y += 250 + Math.floor(rnd() * 150)) rect(200, y, 3800, y + 7);
  for (let i = 0; i < 12; i++) {
    const x = 300 + Math.floor(rnd() * 3200);
    const y = 300 + Math.floor(rnd() * 2200);
    rect(x, y, x + 120, y + 100);
  }
  if (dense) {
    for (let i = 0; i < 6000; i++) {
      const x = Math.floor(rnd() * (W - 40));
      const y = Math.floor(rnd() * (H - 10));
      rect(x, y, x + 6 + Math.floor(rnd() * 30), y + 1 + Math.floor(rnd() * 2));
    }
  }
  return { width: W, height: H, data };
}

function time<T>(label: string, fn: () => T, out: Record<string, number>): T {
  const t0 = performance.now();
  const r = fn();
  out[label] = Math.round(performance.now() - t0);
  return r;
}

function run(name: string, mask: Mask): void {
  const t: Record<string, number> = {};
  time('edt', () => edt(mask, 1), t);
  time('erode r=1.7', () => erodeDisk(mask, 1.7), t);
  time('open r=1.7', () => openDisk(mask, 1.7), t);
  time('close r=1', () => closeDisk(mask, 1), t);
  const wm = time('wallMask (open + top-hat)', () => buildWallMask(mask, CM, { minCm: 5, maxCm: 50 }).mask, t);
  const sk = time('skeletonize', () => skeletonize(wm), t);
  time('pruneSpurs', () => pruneSpurs(sk, 20), t);
  const total =
    (t['close r=1'] ?? 0) +
    (t['wallMask (open + top-hat)'] ?? 0) +
    (t.edt ?? 0) +
    (t.skeletonize ?? 0) +
    (t.pruneSpurs ?? 0);
  console.log(`\n${name} (${W}x${H}, ${mask.data.reduce((s, v) => s + v, 0)} fg px)`);
  for (const [k, v] of Object.entries(t)) console.log(`  ${k.padEnd(28)} ${String(v).padStart(6)} ms`);
  console.log(`  ${'close+wallMask+edt+skel+prune'.padEnd(28)} ${String(total).padStart(6)} ms (target <= 2500)`);
}

run('walls + blocks', floorMask(false));
run('walls + blocks + clutter', floorMask(true));

/** The whole pipeline on the same floors, rendered as black ink on white RGBA. */
function runPipeline(name: string, mask: Mask): void {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i]) data.fill(0, i * 4, i * 4 + 3);
  const t0 = performance.now();
  const r = runDetection({
    roiImage: { width: W, height: H, data },
    cmPerPx: CM,
    params: {
      roiPx: { x: 0, y: 0, width: W, height: H },
      colorSamples: [],
      sensitivity: 0,
      minThicknessCm: 5,
      maxThicknessCm: 50,
      style: 'auto',
    },
  });
  console.log(
    `\nfull runDetection, ${name}: ${Math.round(performance.now() - t0)} ms -> ${r.outcome}, ${r.walls.length} walls`,
  );
  console.log(`  stages: ${JSON.stringify(r.timingsMs)}`);
}
runPipeline('walls + blocks', floorMask(false));
runPipeline('walls + blocks + clutter', floorMask(true));
