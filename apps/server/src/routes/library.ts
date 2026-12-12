import { randomUUID } from 'node:crypto';
import {
  type LibraryItemDto,
  LibraryItemInputSchema,
  LibraryItemPatchSchema,
  type LibraryListResponse,
  type LibraryUsageResponse,
  routePatterns,
} from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { notFound } from '../errors';
import {
  deleteLibraryItem,
  getLibraryItem,
  insertLibraryItem,
  libraryUsage,
  listLibrary,
  patchLibraryItem,
} from '../repos/library';
import { getModelAsset } from '../repos/models';
import { idParam } from './params';

const ListQuery = z.object({ q: z.string().max(200).optional(), kind: z.enum(['catalog', 'box', 'model']).optional() });
/** The kind and the model link are fixed once saved; unknown keys are an error, not silently dropped. */
const PatchBody = LibraryItemPatchSchema.strict();

export function registerLibraryRoutes(app: FastifyInstance, { db }: AppContext): void {
  const requireItem = (id: string): LibraryItemDto => {
    const item = getLibraryItem(db, id);
    if (!item) throw notFound('Library item');
    return item;
  };

  app.get(
    routePatterns.library,
    async (req): Promise<LibraryListResponse> => ({
      items: listLibrary(db, ListQuery.parse(req.query)),
    }),
  );

  app.post(routePatterns.library, async (req, reply): Promise<LibraryItemDto> => {
    const spec = LibraryItemInputSchema.parse(req.body);
    if (spec.modelAssetId !== null && !getModelAsset(db, spec.modelAssetId)) throw notFound('Model asset');
    const id = randomUUID();
    insertLibraryItem(db, id, spec, new Date().toISOString());
    return reply.status(201).send(requireItem(id));
  });

  app.patch(routePatterns.libraryItem, async (req): Promise<LibraryItemDto> => {
    const id = idParam(req.params);
    requireItem(id);
    const patch = PatchBody.parse(req.body);
    patchLibraryItem(db, id, patch, new Date().toISOString());
    return requireItem(id);
  });

  app.delete(routePatterns.libraryItem, async (req, reply) => {
    if (!deleteLibraryItem(db, idParam(req.params))) throw notFound('Library item');
    return reply.status(204).send();
  });

  app.get(routePatterns.libraryItemUsage, async (req): Promise<LibraryUsageResponse> => {
    const id = idParam(req.params);
    requireItem(id);
    return libraryUsage(db, id);
  });
}
