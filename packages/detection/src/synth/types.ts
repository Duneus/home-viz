import type { GroundTruthFile } from '../bench/groundTruth';
import type { RgbaImage } from '../types';

export type SynthVariant =
  | 'clean-filled'
  | 'clean-hatched-fine'
  | 'light-fill'
  | 'shaded-touching'
  | 'outlined'
  | 'hatched-coarse';
export interface SynthOptions {
  seed: number;
  variant: SynthVariant;
  noisy?: { rotateDeg: number; gaussianSigma: number; blurPx: number }; // JPEG step applied by tools/
  cmPerPx?: number; // default: seeded in [0.8, 2.5]
  longSidePx?: number; // force a size (timing fixtures use a 4000 px working size)
}
export interface SynthPlan {
  image: RgbaImage;
  truth: Omit<GroundTruthFile, 'raster'>;
}
