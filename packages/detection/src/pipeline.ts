import type { DetectionParams, Rgb, StageName } from '@hvm/domain';
import { filterAgainstExisting } from './additive';
import { toGray } from './image/gray';
import { resampleToWorking } from './image/resample';
import { edt } from './morph';
import {
  binarize,
  buildWallMask,
  consolidateFineHatch,
  despeckle,
  dominantOrientation,
  extractSegments,
  joinCorners,
  mergeAndBridge,
  pairBands,
  pruneSpurs,
  refineOrientation,
  scoreAndClassify,
  skeletonize,
  toWorld,
  traceSkeleton,
  typicalThicknessPx,
} from './stages';
import type {
  DetectionHooks,
  DetectionInput,
  DetectionResult,
  DetectionSuggestion,
  FailureReason,
  GrayImage,
  Mask,
  WorkToWorld,
} from './types';

/** More raw segments than this means the "walls" are noise: fail instead of grinding through merge/join. */
export const MAX_SEGMENTS = 4000;

const DEFAULTS = { minThicknessCm: 5, maxThicknessCm: 50 };

const finitePositive = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;

/** Defensive copy of the parameters: fuzzed or stale values never reach the stages. */
function sanitize(p: Partial<DetectionParams> | undefined): DetectionParams {
  const min = finitePositive(p?.minThicknessCm, DEFAULTS.minThicknessCm);
  const max = Math.max(finitePositive(p?.maxThicknessCm, DEFAULTS.maxThicknessCm), min * 1.5);
  const s = typeof p?.sensitivity === 'number' && Number.isFinite(p.sensitivity) ? Math.round(p.sensitivity) : 0;
  const samples = Array.isArray(p?.colorSamples)
    ? (p.colorSamples.filter(
        (c) => Array.isArray(c) && c.length === 3 && c.every((v) => typeof v === 'number' && Number.isFinite(v)),
      ) as Rgb[])
    : [];
  return {
    roiPx: p?.roiPx ?? { x: 0, y: 0, width: 0, height: 0 },
    colorSamples: samples,
    sensitivity: Math.max(-2, Math.min(2, s)) as DetectionParams['sensitivity'],
    minThicknessCm: min,
    maxThicknessCm: max,
    style: p?.style ?? 'auto',
  };
}

function failed(
  reason: FailureReason,
  suggestions: DetectionSuggestion[],
  timingsMs: DetectionResult['timingsMs'] = {},
  mask: DetectionResult['mask'] = null,
  overThick = 0,
): DetectionResult {
  return {
    outcome: 'failed',
    failureReason: reason,
    walls: [],
    openings: [],
    suggestions: suggestions.includes('draw-manually') ? suggestions : [...suggestions, 'draw-manually'],
    stats: {
      coverage: 0,
      densityMPerM2: 0,
      largestCycleAreaM2: 0,
      typicalThicknessCm: 0,
      dominantAngleDeg: 0,
      binarization: 'otsu',
      overThickRemovedFraction: overThick,
      droppedAsDuplicates: 0,
    },
    mask,
    timingsMs,
  };
}

const validImage = (img: DetectionInput['roiImage'] | undefined): boolean =>
  !!img &&
  Number.isInteger(img.width) &&
  Number.isInteger(img.height) &&
  img.width > 0 &&
  img.height > 0 &&
  !!img.data &&
  img.data.length === img.width * img.height * 4;

/**
 * Composes the stages of A§5.3 / plan §4. Never throws: unreadable input, a stage exception or an absurd segment
 * count come back as a `failed` result with suggestions (R-19).
 */
export function runDetection(input: DetectionInput, hooks?: DetectionHooks): DetectionResult {
  const timings: DetectionResult['timingsMs'] = {};
  try {
    if (
      !validImage(input?.roiImage) ||
      !(typeof input.cmPerPx === 'number' && input.cmPerPx > 0) ||
      !Number.isFinite(input.cmPerPx)
    ) {
      return failed('raster-unreadable', []);
    }
    return run(input, hooks, timings);
  } catch {
    return failed('crash', ['shrink-region', 'draw-manually'], timings);
  }
}

type WallStyle = 'filled' | 'outlined';
const OUTCOME_RANK = { failed: 0, partial: 1, good: 2 } as const;

function run(
  input: DetectionInput,
  hooks: DetectionHooks | undefined,
  timings: DetectionResult['timingsMs'],
): DetectionResult {
  const now = hooks?.now ?? Date.now;
  const stage = <T>(name: StageName, fn: () => T): T => {
    const t0 = now();
    const r = fn();
    timings[name] = (timings[name] ?? 0) + (now() - t0);
    hooks?.onProgress?.(name, 1);
    return r;
  };
  const params = sanitize(input.params);

  const { image, cmPerWorkPx } = stage('resample', () => resampleToWorking(input.roiImage, input.cmPerPx));
  const map: WorkToWorld = {
    cmPerWorkPx,
    originCm: {
      x: Math.max(0, Number(params.roiPx.x) || 0) * input.cmPerPx,
      y: Math.max(0, Number(params.roiPx.y) || 0) * input.cmPerPx,
    },
  };
  const windowPx = Math.ceil(Math.max(2.5 * params.maxThicknessCm, 125) / cmPerWorkPx);
  const bin = stage('binarize', () => binarize(image, params, { windowPx }));
  const gray = toGray(image);
  const ctx: Ctx = { params, map, cmPerWorkPx, bin, gray, stage, timings };

  // Auto tries filled walls first (§4.2) and falls back to outlined / coarsely hatched ones (R-68) when that does not
  // give a good result; the better outcome wins and ties stay with filled.
  const first = analyse(ctx, params.style === 'outlined' ? 'outlined' : 'filled');
  let result = first;
  if (params.style === 'auto' && first.outcome !== 'good') {
    const alt = analyse(ctx, 'outlined');
    if (OUTCOME_RANK[alt.outcome] > OUTCOME_RANK[first.outcome]) result = alt;
  }
  result.timingsMs = timings;
  if (input.existing) {
    const existing = input.existing;
    const base = result;
    result = stage('additive', () => filterAgainstExisting(base, existing));
  }
  return result;
}

interface Ctx {
  params: DetectionParams;
  map: WorkToWorld;
  cmPerWorkPx: number;
  bin: { mask: Mask; method: 'otsu' | 'sauvola' | 'color' };
  gray: GrayImage;
  stage: <T>(name: StageName, fn: () => T) => T;
  timings: DetectionResult['timingsMs'];
}

/** Everything after binarization for one wall style: mask, skeleton, segments, joins, score. */
function analyse(ctx: Ctx, style: WallStyle): DetectionResult {
  const { params, map, cmPerWorkPx, bin, gray, stage, timings } = ctx;
  const ink =
    style === 'filled'
      ? stage('consolidate', () => consolidateFineHatch(bin.mask, cmPerWorkPx))
      : stage('consolidate', () =>
          pairBands(bin.mask, cmPerWorkPx, { minCm: params.minThicknessCm, maxCm: params.maxThicknessCm }),
        );
  const cleaned = stage('despeckle', () => despeckle(ink, cmPerWorkPx, params.minThicknessCm));
  const walls = stage('wallMask', () =>
    buildWallMask(cleaned, cmPerWorkPx, { minCm: params.minThicknessCm, maxCm: params.maxThicknessCm }),
  );
  const wallMask: Mask = walls.mask;
  const theta0 = stage('orientation', () => dominantOrientation(gray, wallMask));
  let theta = theta0;

  const skel = stage('skeleton', () => {
    const raw = skeletonize(wallMask);
    const dt = edt(wallMask, 1);
    const T = typicalThicknessPx(wallMask, raw, dt);
    return { dt, T, skeleton: T > 0 ? pruneSpurs(raw, 1.5 * T, dt) : raw };
  });
  const finish = (r: DetectionResult): DetectionResult => {
    r.stats.dominantAngleDeg = theta;
    r.stats.binarization = bin.method;
    r.mask = { image: wallMask, toWorld: map };
    r.timingsMs = timings;
    return r;
  };
  if (skel.T <= 0) {
    return finish(
      failed(
        'no-segments',
        ['pick-wall-colour', 'raise-sensitivity', 'shrink-region'],
        timings,
        null,
        walls.overThickRemovedFraction,
      ),
    );
  }
  const T = skel.T;

  const lines = stage('trace', () => traceSkeleton(skel.skeleton));
  const raw = stage('segments', () => {
    theta = refineOrientation(lines, theta0, T);
    return extractSegments(lines, skel.dt, wallMask, {
      T,
      theta0Deg: theta,
      maxThicknessPx: params.maxThicknessCm / cmPerWorkPx,
    });
  });
  if (raw.length > MAX_SEGMENTS) {
    return finish(
      failed('density', ['shrink-region', 'pick-wall-colour'], timings, null, walls.overThickRemovedFraction),
    );
  }
  const merged = stage('merge', () => mergeAndBridge(raw, { T, cmPerWorkPx, gray }));
  const joined = stage('join', () =>
    joinCorners(merged.segments, merged.gaps, { T, cmPerWorkPx, mask: wallMask, gray }),
  );
  const score = stage('score', () =>
    scoreAndClassify({
      segments: joined.segments,
      joined: joined.joinedEnds,
      wallMask,
      cmPerWorkPx,
      overThickRemovedFraction: walls.overThickRemovedFraction,
    }),
  );
  const world = toWorld({
    segments: joined.segments,
    joinedEnds: joined.joinedEnds,
    confidence: score.confidence,
    gaps: joined.gaps,
    map,
  });
  return finish({
    outcome: score.outcome,
    failureReason: score.failureReason,
    walls: world.walls,
    openings: world.openings,
    suggestions: score.suggestions,
    stats: { ...score.stats, typicalThicknessCm: T * cmPerWorkPx },
    mask: null,
    timingsMs: timings,
  });
}
