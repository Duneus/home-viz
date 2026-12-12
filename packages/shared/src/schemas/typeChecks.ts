import type {
  AppSettings,
  Calibration,
  Camera2D,
  Camera3D,
  DetectionParams,
  ItemSpec,
  Layout,
  Opening,
  Placement,
  ProjectDoc,
  ProjectSettings,
  Vec2,
  ViewState,
  Wall,
} from '@hvm/domain';
import type { z } from 'zod';
import type {
  DetectionRunInput,
  LibraryItemInput,
  LibraryItemPatch,
  ModelImportMeta,
  PlanUploadMeta,
  SaveDocRequest,
} from '../api/dto';
import type { DetectionParamsSchema, DetectionRunInputSchema } from './detection';
import type { ProjectDocSchema, ProjectSettingsSchema } from './doc';
import type { CalibrationSchema, OpeningSchema, Vec2Schema, WallSchema } from './geometry';
import type { ItemSpecSchema, LayoutSchema, LibraryItemInputSchema, PlacementSchema } from './items';
import type { ModelImportMetaSchema } from './model';
import type { LibraryItemPatchSchema, PlanUploadMetaSchema, SaveDocRequestSchema } from './requests';
import type { AppSettingsSchema, Camera2DSchema, Camera3DSchema, ViewStateSchema } from './view';

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

/**
 * Compile-time proof that every zod schema infers exactly the hand-written domain/DTO type. Any drift fails
 * `pnpm typecheck`; there is no runtime cost.
 */
export type SchemaTypeChecks = [
  Assert<Equals<z.infer<typeof Vec2Schema>, Vec2>>,
  Assert<Equals<z.infer<typeof CalibrationSchema>, Calibration>>,
  Assert<Equals<z.infer<typeof WallSchema>, Wall>>,
  Assert<Equals<z.infer<typeof OpeningSchema>, Opening>>,
  Assert<Equals<z.infer<typeof LayoutSchema>, Layout>>,
  Assert<Equals<z.infer<typeof PlacementSchema>, Placement>>,
  Assert<Equals<z.infer<typeof ItemSpecSchema>, ItemSpec>>,
  Assert<Equals<z.infer<typeof LibraryItemInputSchema>, LibraryItemInput>>,
  Assert<Equals<z.infer<typeof LibraryItemPatchSchema>, LibraryItemPatch>>,
  Assert<Equals<z.infer<typeof ProjectSettingsSchema>, ProjectSettings>>,
  Assert<Equals<z.infer<typeof ProjectDocSchema>, ProjectDoc>>,
  Assert<Equals<z.infer<typeof Camera2DSchema>, Camera2D>>,
  Assert<Equals<z.infer<typeof Camera3DSchema>, Camera3D>>,
  Assert<Equals<z.infer<typeof ViewStateSchema>, ViewState>>,
  Assert<Equals<z.infer<typeof AppSettingsSchema>, AppSettings>>,
  Assert<Equals<z.infer<typeof DetectionParamsSchema>, DetectionParams>>,
  Assert<Equals<z.infer<typeof DetectionRunInputSchema>, DetectionRunInput>>,
  Assert<Equals<z.infer<typeof ModelImportMetaSchema>, ModelImportMeta>>,
  Assert<Equals<z.infer<typeof PlanUploadMetaSchema>, PlanUploadMeta>>,
  Assert<Equals<z.infer<typeof SaveDocRequestSchema>, SaveDocRequest>>,
];
