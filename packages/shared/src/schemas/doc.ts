import {
  DOC_SCHEMA_VERSION,
  DOMINANT_ANGLE_DEG_RANGE,
  PLAN_OPACITY_RANGE,
  WALL_HEIGHT_RANGE,
  WALL_THICKNESS_RANGE,
} from '@hvm/domain';
import { z } from 'zod';
import { CalibrationSchema, OpeningSchema, WallSchema } from './geometry';
import { LayoutSchema, PlacementSchema } from './items';
import { finite, HexColorSchema, ranged } from './primitives';

export const ProjectSettingsSchema = z.object({
  defaultWallHeightCm: ranged(WALL_HEIGHT_RANGE),
  defaultWallThicknessCm: ranged(WALL_THICKNESS_RANGE),
  dominantAngleDeg: finite.min(DOMINANT_ANGLE_DEG_RANGE[0]).lt(DOMINANT_ANGLE_DEG_RANGE[1]),
  firstDetectionAccepted: z.boolean(),
  floorColor: HexColorSchema,
  floorShowsPlan: z.boolean(),
  planOpacitySetup: ranged(PLAN_OPACITY_RANGE),
  planOpacityFurnish: ranged(PLAN_OPACITY_RANGE),
  shadows: z.boolean(),
  cutaway: z.boolean(),
});

export const ProjectDocSchema = z
  .object({
    schemaVersion: z.literal(DOC_SCHEMA_VERSION),
    settings: ProjectSettingsSchema,
    calibration: CalibrationSchema.nullable(),
    walls: z.record(z.string(), WallSchema),
    openings: z.record(z.string(), OpeningSchema),
    layouts: z.record(z.string(), LayoutSchema),
    placements: z.record(z.string(), PlacementSchema),
  })
  .superRefine((doc, ctx) => {
    if (Object.keys(doc.layouts).length < 1) {
      ctx.addIssue({ code: 'custom', path: ['layouts'], message: 'a document needs at least one layout' });
    }
    for (const [key, opening] of Object.entries(doc.openings)) {
      if (!(opening.wallId in doc.walls)) {
        ctx.addIssue({
          code: 'custom',
          path: ['openings', key, 'wallId'],
          message: `opening references unknown wall ${opening.wallId}`,
        });
      }
    }
    for (const [key, placement] of Object.entries(doc.placements)) {
      if (!(placement.layoutId in doc.layouts)) {
        ctx.addIssue({
          code: 'custom',
          path: ['placements', key, 'layoutId'],
          message: `placement references unknown layout ${placement.layoutId}`,
        });
      }
    }
  });
