import { randomUUID } from 'node:crypto';
import { IMAGE_LIMITS, type PlanFileDto, type PlanMime, PlanUploadMetaSchema, routePatterns, sniff } from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { AppError, invalid, notFound } from '../errors';
import { deletePlan, getPlanByProject, insertPlan, isUncalibrated, planDto } from '../repos/planFiles';
import { getProjectRow, projectExists } from '../repos/projects';
import type { Bucket } from '../storage/files';
import { checkPng, readHeaderOf } from '../storage/inspect';
import { discard, type ReceivedFile } from '../storage/upload';
import { receiveMultipart } from './multipart';
import { idParam } from './params';

type PlanKind = 'png' | 'jpeg' | 'webp' | 'pdf';
const PLAN_FORMATS: Readonly<Record<PlanKind, { mime: PlanMime; ext: string; extensions: readonly string[] }>> = {
  png: { mime: 'image/png', ext: 'png', extensions: ['png'] },
  jpeg: { mime: 'image/jpeg', ext: 'jpg', extensions: ['jpg', 'jpeg', 'jpe', 'jfif'] },
  webp: { mime: 'image/webp', ext: 'webp', extensions: ['webp'] },
  pdf: { mime: 'application/pdf', ext: 'pdf', extensions: ['pdf'] },
};

function planKindOf(original: ReceivedFile): PlanKind {
  const kind = sniff(original.head);
  if (kind !== 'png' && kind !== 'jpeg' && kind !== 'webp' && kind !== 'pdf') {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'The plan must be a PNG, JPEG, WebP or PDF file.');
  }
  const dot = original.filename.lastIndexOf('.');
  const extension = dot >= 0 ? original.filename.slice(dot + 1).toLowerCase() : '';
  if (extension && !PLAN_FORMATS[kind].extensions.includes(extension)) {
    throw new AppError(
      'UNSUPPORTED_MEDIA_TYPE',
      `The file extension ".${extension}" does not match its ${kind} content.`,
    );
  }
  return kind;
}

const tooLarge = (message: string, details: Record<string, unknown>) =>
  new AppError('FILE_INVALID', message, { reason: 'too-large', ...details });

export function registerPlanRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db, data, limits } = ctx;

  /** A plan can be replaced while the stored document has no calibration (a wrong upload must not force a delete). */
  const requireReplaceable = (projectId: string): void => {
    if (getPlanByProject(db, projectId) && !isUncalibrated(db, projectId)) {
      throw new AppError('CONFLICT', "This project's scale is already set, so its plan can no longer be replaced.");
    }
  };

  app.post(routePatterns.projectPlan, async (req, reply): Promise<PlanFileDto> => {
    const projectId = idParam(req.params);
    if (!projectExists(db, projectId)) throw notFound('Project');
    requireReplaceable(projectId);

    const upload = await receiveMultipart(req, {
      meta: PlanUploadMetaSchema,
      tmpDir: data.tmpDir,
      files: {
        original: { maxBytes: limits.planOriginalBytes, required: true },
        raster: { maxBytes: limits.planRasterBytes, required: false },
        thumb: { maxBytes: limits.thumbBytes, required: false },
      },
    });
    const { meta } = upload;
    const { original, raster, thumb } = upload.files;
    const placed: { bucket: Bucket; file: string }[] = [];
    let replaced = null as { original_file: string; raster_file: string } | null;
    const previousThumb = getProjectRow(db, projectId)?.thumbnail_file ?? null;
    try {
      if (!original) throw invalid('Missing file "original".');
      const kind = planKindOf(original);

      if (kind !== 'pdf') {
        const header = await readHeaderOf(original, kind);
        if (header.width * header.height > IMAGE_LIMITS.maxPixels) {
          throw new AppError('FILE_INVALID', 'The image has more than 150 megapixels.', {
            reason: 'too-many-pixels',
            width: header.width,
            height: header.height,
            maxPixels: IMAGE_LIMITS.maxPixels,
          });
        }
      }

      // The working raster: the uploaded one, or the original itself when no re-encode was needed.
      const rasterHeader = raster
        ? await checkPng(raster, IMAGE_LIMITS.workingMaxSide)
        : kind === 'pdf' || meta.downscaled
          ? null
          : await readHeaderOf(original, kind);
      if (!rasterHeader) throw invalid('"raster" is required for PDF plans and for downscaled images.');
      if (rasterHeader.width !== meta.widthPx || rasterHeader.height !== meta.heightPx) {
        throw new AppError('FILE_INVALID', 'The working raster does not match meta.widthPx/heightPx.', {
          reason: 'dimension-mismatch',
          actual: { width: rasterHeader.width, height: rasterHeader.height },
          expected: { width: meta.widthPx, height: meta.heightPx },
        });
      }
      if (Math.max(rasterHeader.width, rasterHeader.height) > IMAGE_LIMITS.workingMaxSide) {
        throw tooLarge(`The working raster is larger than ${IMAGE_LIMITS.workingMaxSide} px.`, {
          maxSide: IMAGE_LIMITS.workingMaxSide,
        });
      }
      if (thumb) await checkPng(thumb, IMAGE_LIMITS.thumbMaxSide);

      const planId = randomUUID();
      const originalFile = `${planId}.${PLAN_FORMATS[kind].ext}`;
      const rasterFile = raster ? `${planId}.raster.png` : originalFile;
      const thumbFile = thumb ? `project-${projectId}.png` : null;
      const move = async (file: ReceivedFile, bucket: Bucket, name: string) => {
        await data.place(file.tmpPath, bucket, name);
        placed.push({ bucket, file: name });
      };
      await move(original, 'plans', originalFile);
      if (raster) await move(raster, 'plans', rasterFile);
      if (thumb && thumbFile) await move(thumb, 'thumbs', thumbFile);

      const now = new Date().toISOString();
      db.transaction(() => {
        if (!projectExists(db, projectId)) throw notFound('Project');
        requireReplaceable(projectId);
        replaced = deletePlan(db, projectId);
        insertPlan(db, {
          id: planId,
          project_id: projectId,
          original_name: original.filename,
          original_file: originalFile,
          mime: PLAN_FORMATS[kind].mime,
          size_bytes: original.size,
          sha256: original.sha256,
          raster_file: rasterFile,
          width_px: meta.widthPx,
          height_px: meta.heightPx,
          original_width_px: meta.originalWidthPx,
          original_height_px: meta.originalHeightPx,
          pdf_page_count: meta.pdfPageCount,
          downscaled: meta.downscaled ? 1 : 0,
          created_at: now,
        });
        db.prepare('UPDATE projects SET thumbnail_file = ?, updated_at = ? WHERE id = ?').run(
          thumbFile,
          now,
          projectId,
        );
      })();
      placed.length = 0;
      if (replaced) {
        // The replaced plan was never calibrated, so nothing refers to it; its thumbnail goes unless it was overwritten.
        for (const file of new Set([replaced.original_file, replaced.raster_file])) await data.remove('plans', file);
        if (previousThumb && previousThumb !== thumbFile) await data.remove('thumbs', previousThumb);
      }

      const row = getPlanByProject(db, projectId);
      if (!row) throw new AppError('INTERNAL', 'The plan was not saved.');
      return reply.status(201).send(planDto(row));
    } catch (e) {
      for (const { bucket, file } of placed) await data.remove(bucket, file);
      throw e;
    } finally {
      await discard([original, raster, thumb]);
    }
  });
}
