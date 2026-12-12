/** Detection data types shared across packages (A§3.1, A§5.2). Defined once, re-exported by @hvm/detection. */
export interface RectPx {
  x: number;
  y: number;
  width: number;
  height: number;
} // working-raster px
export type Rgb = [number, number, number];
export interface DetectionParams {
  roiPx: RectPx; // default: whole raster
  colorSamples: Rgb[]; // [] => grayscale path
  sensitivity: -2 | -1 | 0 | 1 | 2; // threshold shift (+-5-10 %) or deltaE tolerance with colour samples
  minThicknessCm: number; // 5
  maxThicknessCm: number; // 50
  style: 'auto' | 'filled' | 'outlined'; // 'auto' = 'filled' until R-68
}
export type DetectionOutcome = 'good' | 'partial' | 'failed';
export type StageName =
  | 'resample'
  | 'binarize'
  | 'consolidate'
  | 'despeckle'
  | 'wallMask'
  | 'orientation'
  | 'skeleton'
  | 'trace'
  | 'segments'
  | 'merge'
  | 'join'
  | 'additive'
  | 'score';
