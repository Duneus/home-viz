import type { DetectionInput, DetectionResult, RgbaImage } from '../types';
import { dist } from './geom';
import type { GroundTruthFile } from './groundTruth';
import { computeMetrics, type MeasuredOpening, type MeasuredWall, type PlanMetrics } from './metrics';

export type BenchGroup = 'clean' | 'timing' | 'noisy' | 'report' | 'real';

export interface BenchFixture {
  id: string;
  groups: BenchGroup[];
  image: RgbaImage;
  truth: Omit<GroundTruthFile, 'raster'>;
}

/** The bench calls the detector with the exact input the app builds, plus the fixture (test detectors use its truth). */
export type Detector = (input: DetectionInput, fixture: BenchFixture) => DetectionResult;

export interface FixtureResult {
  id: string;
  groups: BenchGroup[];
  tags: string[];
  outcome: DetectionResult['outcome'] | null;
  failureReason: DetectionResult['failureReason'];
  suggestions: DetectionResult['suggestions'];
  /** error message when the detector threw (a bench failure on every set) */
  threw: string | null;
  timesMs: number[];
  medianMs: number;
  metrics: PlanMetrics;
  walls: number;
  imageSize: [number, number];
}

export function cropImage(img: RgbaImage, r: { x: number; y: number; width: number; height: number }): RgbaImage {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(img.width, Math.ceil(r.x + r.width));
  const y1 = Math.min(img.height, Math.ceil(r.y + r.height));
  if (x0 === 0 && y0 === 0 && x1 === img.width && y1 === img.height) return img;
  const w = x1 - x0;
  const h = y1 - y0;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

export const cmPerPxOf = (c: GroundTruthFile['calibration']): number => c.lengthCm / dist(c.p1, c.p2);

export function inputFor(fx: BenchFixture): DetectionInput {
  const t = fx.truth;
  return {
    roiImage: cropImage(fx.image, t.roiPx),
    cmPerPx: cmPerPxOf(t.calibration),
    params: {
      roiPx: t.roiPx,
      colorSamples: t.colorSamples ?? [],
      sensitivity: 0,
      minThicknessCm: 5,
      maxThicknessCm: 50,
      style: 'auto',
    },
  };
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : (s[Math.floor((s.length - 1) / 2)] as number);
};

/**
 * Runs the detector `runs` times (the first result feeds the metrics) and scores it against the fixture's truth.
 * Detected world coordinates are relative to the ROI crop (the detector sees only `roiImage`), so the ROI origin is
 * added before scoring. A throwing detector is recorded, scored as "nothing detected", and fails every gate.
 */
export function runFixture(fx: BenchFixture, detector: Detector, now: () => number, runs = 1): FixtureResult {
  const input = inputFor(fx);
  const timesMs: number[] = [];
  let first: DetectionResult | null = null;
  let threw: string | null = null;
  for (let i = 0; i < runs; i++) {
    const t0 = now();
    try {
      const res = detector(input, fx);
      timesMs.push(now() - t0);
      first ??= res;
    } catch (e) {
      timesMs.push(now() - t0);
      threw = e instanceof Error ? e.message : String(e);
      break;
    }
  }
  const s = cmPerPxOf(fx.truth.calibration);
  const ox = fx.truth.roiPx.x * s;
  const oy = fx.truth.roiPx.y * s;
  const walls: MeasuredWall[] = (first?.walls ?? []).map((w) => ({
    tempId: w.tempId,
    a: { x: w.a.x + ox, y: w.a.y + oy },
    b: { x: w.b.x + ox, y: w.b.y + oy },
    thicknessCm: w.thicknessCm,
  }));
  const openings: MeasuredOpening[] = (first?.openings ?? []).map((o) => ({
    wallTempId: o.wallTempId,
    offsetCm: o.offsetCm,
    widthCm: o.widthCm,
  }));
  return {
    id: fx.id,
    groups: fx.groups,
    tags: fx.truth.tags,
    outcome: first?.outcome ?? null,
    failureReason: first?.failureReason ?? null,
    suggestions: first?.suggestions ?? [],
    threw,
    timesMs,
    medianMs: median(timesMs),
    metrics: computeMetrics(fx.truth, { walls, openings }),
    walls: walls.length,
    imageSize: [fx.image.width, fx.image.height],
  };
}
