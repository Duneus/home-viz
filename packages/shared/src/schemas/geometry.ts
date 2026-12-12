import {
  MIN_WALL_LENGTH_CM,
  OPENING_HEIGHT_RANGE,
  OPENING_SILL_RANGE,
  WALL_HEIGHT_RANGE,
  WALL_THICKNESS_RANGE,
} from '@hvm/domain';
import { z } from 'zod';
import { finite, IdSchema, ranged, worldCoord } from './primitives';

/** A point in the plan (world cm or working-raster px, depending on the field). */
export const Vec2Schema = z.object({ x: finite, y: finite });
/** A point in world cm, bounded to the supported area. */
export const WorldVec2Schema = z.object({ x: worldCoord, y: worldCoord });

export const CalibrationSchema = z.object({
  p1: Vec2Schema,
  p2: Vec2Schema,
  lengthCm: finite.positive(),
});

export const WallSchema = z
  .object({
    id: IdSchema,
    a: WorldVec2Schema,
    b: WorldVec2Schema,
    thicknessCm: ranged(WALL_THICKNESS_RANGE),
    heightCm: ranged(WALL_HEIGHT_RANGE),
    source: z.enum(['auto', 'manual']),
    confidence: finite.nullable(),
    detectionRunId: IdSchema.nullable(),
  })
  .refine((w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) >= MIN_WALL_LENGTH_CM, {
    message: `wall must be at least ${MIN_WALL_LENGTH_CM} cm long`,
    path: ['b'],
  });

export const OpeningSchema = z.object({
  id: IdSchema,
  wallId: IdSchema,
  type: z.enum(['door', 'window', 'passage']),
  status: z.enum(['suggested', 'confirmed']),
  offsetCm: finite,
  widthCm: finite.positive(),
  heightCm: ranged(OPENING_HEIGHT_RANGE),
  sillCm: ranged(OPENING_SILL_RANGE),
  hinge: z.enum(['start', 'end']),
  swing: z.enum(['left', 'right']),
  guessedType: z.enum(['door', 'window']).nullable(),
});
