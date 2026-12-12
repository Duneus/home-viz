import { z } from 'zod';
import { ProjectDocSchema } from './doc';
import { itemSpecShape } from './items';
import { finite } from './primitives';
import { ViewStateSchema } from './view';

/** POST /api/projects and PATCH /api/projects/:id */
export const ProjectNameInputSchema = z.object({ name: z.string().min(1).max(80) });

/** PUT /api/projects/:id/doc */
export const SaveDocRequestSchema = z.object({ baseRev: finite.int().min(0), doc: ProjectDocSchema });

/** PUT /api/projects/:id/view-state */
export const SaveViewStateRequestSchema = z.object({ viewState: ViewStateSchema });

/** `meta` field of POST /api/projects/:id/plan (multipart). */
export const PlanUploadMetaSchema = z.object({
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
  originalWidthPx: z.number().int().positive(),
  originalHeightPx: z.number().int().positive(),
  pdfPageCount: z.number().int().positive().nullable(),
  downscaled: z.boolean(),
});

/** PATCH /api/library/:id: everything except the kind and model link. */
export const LibraryItemPatchSchema = z
  .object({
    name: itemSpecShape.name,
    widthCm: itemSpecShape.widthCm,
    depthCm: itemSpecShape.depthCm,
    heightCm: itemSpecShape.heightCm,
    elevationCm: itemSpecShape.elevationCm,
    color: itemSpecShape.color,
    collides: itemSpecShape.collides,
    notes: itemSpecShape.notes,
  })
  .partial();
