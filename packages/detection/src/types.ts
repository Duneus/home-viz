import type { DetectionOutcome, DetectionParams, Opening, RectPx, Rgb, StageName, Vec2, Wall } from '@hvm/domain';

// Defined once in @hvm/domain (A§3.1); re-exported so detection callers have a single import.
export type { DetectionOutcome, DetectionParams, RectPx, Rgb, StageName };

/* ---- Image types (A§5.1) ---- */
/** Row-major RGBA. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
/** 0..255 */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}
/** 0 | 1 */
export interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
}
/** e.g. distance transform */
export interface FloatField {
  width: number;
  height: number;
  data: Float32Array;
}
/** Affine map from detection working-resolution px to world cm: world = (p * cmPerWorkPx) + originCm */
export interface WorkToWorld {
  cmPerWorkPx: number;
  originCm: Vec2;
}

/* ---- Input, hooks and result (A§5.2) ---- */
export interface DetectionInput {
  roiImage: RgbaImage; // the ROI crop of the working raster (worker crops while decoding)
  cmPerPx: number; // calibration of the working raster
  params: DetectionParams;
  existing?: { walls: Wall[]; openings: Opening[] }; // R-20 additive filter
}
export interface DetectionHooks {
  onProgress?(stage: StageName, fraction: number): void;
  now?(): number;
}

export interface DetectedWall {
  tempId: string; // 'w0', 'w1', ... (stable within one result)
  a: Vec2;
  b: Vec2; // world cm
  thicknessCm: number;
  confidence: number; // [0, 1]; < 0.5 flagged (orange dashed)
  danglingA: boolean;
  danglingB: boolean; // red dots (R-17)
}
export interface SuggestedOpening {
  tempId: string;
  wallTempId: string;
  offsetCm: number; // distance from the wall's a to the opening CENTRE
  widthCm: number;
  guessedType: 'door' | 'window'; // 'door' unless image evidence says window (R-21 Should)
}
export type FailureReason = 'no-segments' | 'low-coverage' | 'density' | 'crash' | 'timeout' | 'raster-unreadable';
export type DetectionSuggestion =
  | 'shrink-region'
  | 'pick-wall-colour'
  | 'raise-sensitivity'
  | 'draw-manually'
  | 'outline-not-closed';
export interface DetectionResult {
  outcome: DetectionOutcome;
  failureReason: FailureReason | null;
  walls: DetectedWall[]; // populated even when failed ("Show anyway")
  openings: SuggestedOpening[];
  suggestions: DetectionSuggestion[];
  stats: {
    coverage: number; // §4.5
    densityMPerM2: number;
    largestCycleAreaM2: number;
    typicalThicknessCm: number; // T = mode of 2*DT (§4.2); NOT the Accept default (see AcceptInput)
    dominantAngleDeg: number; // theta0 in [0, 90)
    binarization: 'otsu' | 'sauvola' | 'color';
    overThickRemovedFraction: number; // share of mask removed by the top-hat (drives 'pick-wall-colour')
    droppedAsDuplicates: number; // R-20
  };
  /** "Show what the detector sees" (the worker turns it into a coloured ImageBitmap before posting, A§7.10). */
  mask: { image: Mask; toWorld: WorkToWorld } | null;
  timingsMs: Partial<Record<StageName, number>>;
}
