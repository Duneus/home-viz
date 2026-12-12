import type { OpeningType, RectPx, Rgb, Vec2 } from '@hvm/domain';
import { z } from 'zod';

/**
 * Used by the synthetic generator, samples/plans/<name>.json (R-67) and the dump script (A§5.4).
 * `offsetCm` is the distance from the wall's `a` to the opening's CENTRE (A§5).
 */
export interface GroundTruthFile {
  version: 1;
  source: 'synthetic' | 'real';
  raster: string; // working-raster PNG, relative to the JSON ('<name>.raster.png')
  calibration: { p1: Vec2; p2: Vec2; lengthCm: number }; // working-raster px
  roiPx: RectPx;
  colorSamples?: Rgb[];
  tags: GroundTruthTag[];
  walls: { a: Vec2; b: Vec2; thicknessCm: number }[]; // world cm; continuous through openings
  openings: { wall: number; offsetCm: number; widthCm: number; type: OpeningType }[]; // offsetCm = centre
}

export type GroundTruthTag =
  | 'clean'
  | 'noisy'
  | 'filled'
  | 'hatched-fine'
  | 'hatched-coarse'
  | 'outlined'
  | 'light-fill'
  | 'shaded-touching';

export const GROUND_TRUTH_TAGS = [
  'clean',
  'noisy',
  'filled',
  'hatched-fine',
  'hatched-coarse',
  'outlined',
  'light-fill',
  'shaded-touching',
] as const satisfies readonly GroundTruthTag[];

const finite = z.number().refine(Number.isFinite, 'must be finite');
const Vec2Schema = z.object({ x: finite, y: finite });
const RgbSchema = z.tuple([z.number().min(0).max(255), z.number().min(0).max(255), z.number().min(0).max(255)]);

export const GroundTruthFileSchema = z
  .object({
    version: z.literal(1),
    source: z.enum(['synthetic', 'real']),
    raster: z.string().min(1),
    calibration: z.object({ p1: Vec2Schema, p2: Vec2Schema, lengthCm: finite.refine((v) => v > 0, 'must be > 0') }),
    roiPx: z.object({
      x: finite.refine((v) => v >= 0),
      y: finite.refine((v) => v >= 0),
      width: finite.refine((v) => v > 0),
      height: finite.refine((v) => v > 0),
    }),
    colorSamples: z.array(RgbSchema).optional(),
    tags: z.array(z.enum(GROUND_TRUTH_TAGS)),
    walls: z.array(z.object({ a: Vec2Schema, b: Vec2Schema, thicknessCm: finite.refine((v) => v > 0) })),
    openings: z.array(
      z.object({
        wall: z.number().int().min(0),
        offsetCm: finite.refine((v) => v >= 0),
        widthCm: finite.refine((v) => v > 0),
        type: z.enum(['door', 'window', 'passage']),
      }),
    ),
  })
  .superRefine((f, ctx) => {
    f.openings.forEach((o, i) => {
      if (o.wall >= f.walls.length)
        ctx.addIssue({ code: 'custom', path: ['openings', i, 'wall'], message: 'no such wall' });
    });
  });

// Compile-time equality of schema output and interface (A§6.1 style).
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const schemaMatchesType: Equals<z.infer<typeof GroundTruthFileSchema>, GroundTruthFile> = true;
void schemaMatchesType;

export function parseGroundTruth(json: unknown): GroundTruthFile {
  return GroundTruthFileSchema.parse(json);
}
