import { ITEM_DEPTH_RANGE, ITEM_HEIGHT_RANGE, ITEM_NAME_LENGTH_RANGE, ITEM_WIDTH_RANGE } from '@hvm/domain';
import { z } from 'zod';
import { HexColorSchema, QuatSchema, ranged, Vec3Schema } from './primitives';

/** `meta` field of POST /api/models (multipart). */
export const ModelImportMetaSchema = z.object({
  name: z.string().min(ITEM_NAME_LENGTH_RANGE[0]).max(ITEM_NAME_LENGTH_RANGE[1]),
  widthCm: ranged(ITEM_WIDTH_RANGE),
  depthCm: ranged(ITEM_DEPTH_RANGE),
  heightCm: ranged(ITEM_HEIGHT_RANGE),
  color: HexColorSchema,
  orientation: QuatSchema,
  orientedBBoxM: z.object({ min: Vec3Schema, max: Vec3Schema }),
  triangleCount: z.number().int().min(0),
});
