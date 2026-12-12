import { z } from 'zod';
import { finite } from './primitives';

export const RectPxSchema = z.object({ x: finite, y: finite, width: finite, height: finite });
export const RgbSchema = z.tuple([finite, finite, finite]);

export const DetectionParamsSchema = z.object({
  roiPx: RectPxSchema,
  colorSamples: z.array(RgbSchema),
  sensitivity: z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(1), z.literal(2)]),
  minThicknessCm: finite.positive(),
  maxThicknessCm: finite.positive(),
  style: z.enum(['auto', 'filled', 'outlined']),
});

export const DetectionOutcomeSchema = z.enum(['good', 'partial', 'failed']);

/** POST /api/projects/:id/detection-runs body. */
export const DetectionRunInputSchema = z.object({
  params: DetectionParamsSchema,
  outcome: DetectionOutcomeSchema,
  coverage: finite,
  durationMs: finite.min(0),
  wallCount: z.number().int().min(0),
});
