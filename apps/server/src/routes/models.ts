import { randomUUID } from 'node:crypto';
import {
  type ModelAssetDto,
  ModelImportMetaSchema,
  type ModelImportResponse,
  type ModelListResponse,
  routePatterns,
} from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { invalid, notFound } from '../errors';
import { getLibraryItem, insertLibraryItem } from '../repos/library';
import { getModelAsset, getModelAssets, insertModelAsset, modelAssetDto } from '../repos/models';
import type { Bucket } from '../storage/files';
import { checkPng, inspectModel } from '../storage/inspect';
import { discard } from '../storage/upload';
import { receiveMultipart } from './multipart';
import { idParam } from './params';

const MODEL_THUMB_MAX_SIDE = 512;
const MAX_IDS = 200;

export function registerModelRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db, data, limits } = ctx;

  app.post(routePatterns.models, async (req, reply): Promise<ModelImportResponse> => {
    const upload = await receiveMultipart(req, {
      meta: ModelImportMetaSchema,
      tmpDir: data.tmpDir,
      files: {
        file: { maxBytes: limits.modelBytes, required: true },
        thumb: { maxBytes: limits.thumbBytes, required: false },
      },
    });
    const { meta } = upload;
    const { file, thumb } = upload.files;
    const placed: { bucket: Bucket; file: string }[] = [];
    try {
      if (!file) throw invalid('Missing file "file".');
      const format = await inspectModel(file);
      if (thumb) await checkPng(thumb, MODEL_THUMB_MAX_SIDE);

      const assetId = randomUUID();
      const modelFile = `${assetId}.${format}`;
      const thumbFile = thumb ? `model-${assetId}.png` : null;
      await data.place(file.tmpPath, 'models', modelFile);
      placed.push({ bucket: 'models', file: modelFile });
      if (thumb && thumbFile) {
        await data.place(thumb.tmpPath, 'thumbs', thumbFile);
        placed.push({ bucket: 'thumbs', file: thumbFile });
      }

      const now = new Date().toISOString();
      const itemId = randomUUID();
      db.transaction(() => {
        insertModelAsset(db, {
          id: assetId,
          original_name: file.filename,
          file: modelFile,
          format,
          size_bytes: file.size,
          sha256: file.sha256,
          orientation: JSON.stringify(meta.orientation),
          oriented_bbox_m: JSON.stringify(meta.orientedBBoxM),
          triangle_count: meta.triangleCount,
          thumbnail_file: thumbFile,
          created_at: now,
        });
        insertLibraryItem(
          db,
          itemId,
          {
            name: meta.name,
            kind: 'model',
            catalogType: null,
            modelAssetId: assetId,
            widthCm: meta.widthCm,
            depthCm: meta.depthCm,
            heightCm: meta.heightCm,
            elevationCm: 0,
            color: meta.color,
            collides: true,
            notes: '',
          },
          now,
        );
      })();
      placed.length = 0;

      const asset = getModelAsset(db, assetId);
      const libraryItem = getLibraryItem(db, itemId);
      if (!asset || !libraryItem) throw notFound('Model asset');
      return reply.status(201).send({ asset: modelAssetDto(asset), libraryItem });
    } catch (e) {
      for (const { bucket, file: name } of placed) await data.remove(bucket, name);
      throw e;
    } finally {
      await discard([file, thumb]);
    }
  });

  app.get(routePatterns.models, async (req): Promise<ModelListResponse> => {
    const raw = (req.query as { ids?: unknown }).ids;
    if (raw !== undefined && typeof raw !== 'string') throw invalid('"ids" must be a comma-separated list.');
    const ids = [...new Set((raw ?? '').split(',').filter((id) => id.length > 0))];
    if (ids.length > MAX_IDS) throw invalid(`At most ${MAX_IDS} ids per request.`);
    return { assets: getModelAssets(db, ids).map(modelAssetDto) };
  });

  app.get(routePatterns.model, async (req): Promise<ModelAssetDto> => {
    const asset = getModelAsset(db, idParam(req.params));
    if (!asset) throw notFound('Model asset');
    return modelAssetDto(asset);
  });
}
