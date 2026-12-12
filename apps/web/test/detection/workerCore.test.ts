import type { RgbaImage } from '@hvm/detection';
import type { RectPx } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import { createProgressMapper } from '../../src/detection/progress';
import type { FromDetectionWorker, ToDetectionWorker } from '../../src/detection/protocol';
import { handleRun, MASK_RGBA, maskToRgba, type WorkerDeps } from '../../src/detection/workerCore';

/** A 900 x 700 white plan with a 500 x 360 room (10 px walls) at (200, 150); 1 px = 1 cm. */
function plan(): RgbaImage {
  const width = 900;
  const height = 700;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const ink = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * width + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 30;
      }
    }
  };
  ink(200, 150, 500, 10);
  ink(200, 500, 510, 10);
  ink(200, 150, 10, 360);
  ink(700, 150, 10, 360);
  return { width, height, data };
}

function crop(src: RgbaImage, roi: RectPx): RgbaImage {
  const out = new Uint8ClampedArray(roi.width * roi.height * 4);
  for (let y = 0; y < roi.height; y++) {
    const from = ((roi.y + y) * src.width + roi.x) * 4;
    out.set(src.data.subarray(from, from + roi.width * 4), y * roi.width * 4);
  }
  return { width: roi.width, height: roi.height, data: out };
}

function harness(opts: { failDecode?: boolean } = {}) {
  const posted: { msg: FromDetectionWorker; transfer?: Transferable[] }[] = [];
  const decoded: RectPx[] = [];
  const deps: WorkerDeps = {
    async decodeRoi(_url, roi) {
      if (opts.failDecode) throw new Error('404 Not Found');
      const clamped = { x: Math.max(0, roi.x), y: Math.max(0, roi.y), width: roi.width, height: roi.height };
      decoded.push(clamped);
      return { image: crop(plan(), clamped), roi: clamped };
    },
    async makeBitmap(_rgba, width, height) {
      return { width, height, close() {} } as unknown as ImageBitmap;
    },
    post: (msg, transfer) => posted.push({ msg, transfer }),
  };
  return { deps, posted, decoded };
}

const request = (roi: RectPx, wantMask = true): ToDetectionWorker => ({
  type: 'run',
  runId: 'r1',
  rasterUrl: '/raster.png',
  cmPerPx: 1,
  params: { roiPx: roi, colorSamples: [], sensitivity: 0, minThicknessCm: 5, maxThicknessCm: 50, style: 'auto' },
  existing: { walls: [], openings: [] },
  wantMask,
});

describe('detection worker core (A§7.10)', () => {
  it('decodes only the ROI, reports monotone progress and answers in ABSOLUTE world cm', async () => {
    const h = harness();
    await handleRun(request({ x: 100, y: 50, width: 700, height: 600 }), h.deps);
    expect(h.decoded).toEqual([{ x: 100, y: 50, width: 700, height: 600 }]);

    const progress = h.posted.flatMap((p) => (p.msg.type === 'progress' ? [p.msg.fraction] : []));
    expect(progress.length).toBeGreaterThan(5);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    expect(Math.max(...progress)).toBeLessThan(1);

    const last = h.posted[h.posted.length - 1];
    expect(last?.msg.type).toBe('result');
    if (last?.msg.type !== 'result') return;
    const { result, maskPreview } = last.msg;
    expect('mask' in result).toBe(false);
    expect(result.walls.length).toBeGreaterThanOrEqual(4);
    // the room's top wall centre-line is y = 155 in the plan; the ROI starts at y = 50: absolute, not ROI-relative
    const xs = result.walls.flatMap((w) => [w.a.x, w.b.x]);
    const ys = result.walls.flatMap((w) => [w.a.y, w.b.y]);
    expect(Math.min(...xs)).toBeGreaterThan(195);
    expect(Math.min(...xs)).toBeLessThan(215);
    expect(Math.min(...ys)).toBeGreaterThan(145);
    expect(Math.min(...ys)).toBeLessThan(165);
    expect(maskPreview?.toWorld.originCm).toEqual({ x: 100, y: 50 });
    expect(last.transfer).toEqual([maskPreview?.bitmap]);
  });

  it('sends no mask when it is not wanted', async () => {
    const h = harness();
    await handleRun(request({ x: 0, y: 0, width: 900, height: 700 }, false), h.deps);
    const last = h.posted[h.posted.length - 1];
    expect(last?.msg.type === 'result' && last.msg.maskPreview).toBeNull();
  });

  it('an unreadable raster is reported as raster-unreadable, not thrown', async () => {
    const h = harness({ failDecode: true });
    await handleRun(request({ x: 0, y: 0, width: 10, height: 10 }), h.deps);
    expect(h.posted).toHaveLength(1);
    expect(h.posted[0]?.msg).toMatchObject({ type: 'error', reason: 'raster-unreadable', message: '404 Not Found' });
  });

  it('a pipeline exception is reported as an internal error', async () => {
    const h = harness();
    h.deps.makeBitmap = async () => {
      throw new Error('out of memory');
    };
    await handleRun(request({ x: 0, y: 0, width: 900, height: 700 }), h.deps);
    expect(h.posted[h.posted.length - 1]?.msg).toMatchObject({ type: 'error', reason: 'internal' });
  });
});

describe('mask preview and progress mapping', () => {
  it('tints wall pixels and leaves the rest transparent', () => {
    const rgba = maskToRgba({ width: 2, height: 1, data: Uint8Array.of(1, 0) });
    expect([...rgba]).toEqual([...MASK_RGBA, 0, 0, 0, 0]);
  });

  it('progress is monotone even when the auto style repeats the later stages', () => {
    const map = createProgressMapper();
    const a = map('wallMask', 1);
    const b = map('score', 1);
    const c = map('consolidate', 1); // second analysis pass
    expect(b).toBeGreaterThan(a);
    expect(c).toBe(b);
    expect(map('additive', 1)).toBeLessThan(1);
  });
});
