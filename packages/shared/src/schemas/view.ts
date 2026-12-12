import { SPLIT_RATIO_RANGE } from '@hvm/domain';
import { z } from 'zod';
import { finite, IdSchema, ranged, Vec3Schema } from './primitives';

export const Camera2DSchema = z.object({ cx: finite, cy: finite, zoom: finite.positive() });
export const Camera3DSchema = z.object({ position: Vec3Schema, target: Vec3Schema });

export const ViewStateSchema = z.object({
  step: z.enum(['setup', 'furnish']),
  viewMode: z.enum(['2d', 'split', '3d']),
  activeLayoutId: IdSchema.nullable(),
  camera2D: Camera2DSchema.nullable(),
  camera3D: Camera3DSchema.nullable(),
  planHidden: z.boolean(),
});

export const AppSettingsSchema = z.object({
  snapping: z.boolean(),
  grid: z.boolean(),
  splitRatio: ranged(SPLIT_RATIO_RANGE),
});
