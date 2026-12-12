import type { OpeningType, RectPx, Rgb, Vec2 } from '@hvm/domain';

/**
 * Used by the synthetic generator, samples/plans/<name>.json (R-67) and the dump script. WP-04a adds the zod
 * schema that validates it.
 */
export interface GroundTruthFile {
  version: 1;
  source: 'synthetic' | 'real';
  raster: string; // working-raster PNG, relative to the JSON ('<name>.raster.png')
  calibration: { p1: Vec2; p2: Vec2; lengthCm: number }; // working-raster px
  roiPx: RectPx;
  colorSamples?: Rgb[];
  tags: Array<
    'clean' | 'noisy' | 'filled' | 'hatched-fine' | 'hatched-coarse' | 'outlined' | 'light-fill' | 'shaded-touching'
  >;
  walls: { a: Vec2; b: Vec2; thicknessCm: number }[]; // world cm; continuous through openings
  openings: { wall: number; offsetCm: number; widthCm: number; type: OpeningType }[]; // offsetCm = centre
}
