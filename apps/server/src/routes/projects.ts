import { randomUUID } from 'node:crypto';
import { createDefaultDoc } from '@hvm/domain';
import {
  type ProjectBundle,
  type ProjectListResponse,
  type ProjectSummary,
  ProjectNameInputSchema,
  routePatterns,
  type SaveDocResponse,
  SaveDocRequestSchema,
  SaveViewStateRequestSchema,
} from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { notFound } from '../errors';
import { getModelAssets, modelAssetDto } from '../repos/models';
import { getPlanByProject, planDto } from '../repos/planFiles';
import {
  deleteProject,
  getProjectRow,
  getProjectSummary,
  insertProject,
  listProjects,
  loadDoc,
  loadViewState,
  projectExists,
  referencedModelAssetIds,
  renameProject,
  saveDoc,
  saveViewState,
} from '../repos/projects';
import { idParam } from './params';

/** Names are trimmed before the shared length check, so "  " is rejected. */
const NameBody = ProjectNameInputSchema.extend({ name: z.string().trim().min(1).max(80) });

export function registerProjectRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db, data } = ctx;

  function bundleOf(id: string): ProjectBundle {
    const row = getProjectRow(db, id);
    const summary = getProjectSummary(db, id);
    if (!row || !summary) throw notFound('Project');
    const doc = loadDoc(row);
    const plan = getPlanByProject(db, id);
    return {
      project: summary,
      doc,
      rev: row.rev,
      viewState: loadViewState(row),
      plan: plan ? planDto(plan) : null,
      modelAssets: getModelAssets(db, referencedModelAssetIds(doc)).map(modelAssetDto),
    };
  }

  app.get(routePatterns.projects, async (): Promise<ProjectListResponse> => ({ projects: listProjects(db) }));

  app.post(routePatterns.projects, async (req, reply): Promise<ProjectBundle> => {
    const { name } = NameBody.parse(req.body);
    const id = randomUUID();
    const now = new Date().toISOString();
    insertProject(db, { id, name, now, doc: createDefaultDoc({ layoutId: randomUUID(), createdAt: now }) });
    return reply.status(201).send(bundleOf(id));
  });

  app.get(routePatterns.project, async (req): Promise<ProjectBundle> => bundleOf(idParam(req.params)));

  app.patch(routePatterns.project, async (req): Promise<ProjectSummary> => {
    const id = idParam(req.params);
    const { name } = NameBody.parse(req.body);
    if (!renameProject(db, id, name, new Date().toISOString())) throw notFound('Project');
    const summary = getProjectSummary(db, id);
    if (!summary) throw notFound('Project');
    return summary;
  });

  app.delete(routePatterns.project, async (req, reply) => {
    const removed = deleteProject(db, idParam(req.params));
    if (!removed) throw notFound('Project');
    const failures = await Promise.all([
      data.remove('thumbs', removed.thumbnail),
      ...removed.planFiles.map((file) => data.remove('plans', file)),
    ]);
    for (const failure of failures) if (failure) req.log.warn({ err: failure }, 'could not delete a project file');
    return reply.status(204).send();
  });

  app.put(routePatterns.projectDoc, async (req): Promise<SaveDocResponse> => {
    const id = idParam(req.params);
    if (!projectExists(db, id)) throw notFound('Project');
    const body = SaveDocRequestSchema.parse(req.body);
    const now = new Date().toISOString();
    const saved = saveDoc(db, id, body.doc, body.baseRev, now);
    if (!saved) throw notFound('Project');
    return { rev: saved.rev, updatedAt: now, overwroteNewer: saved.overwroteNewer };
  });

  app.put(routePatterns.projectViewState, async (req, reply) => {
    const id = idParam(req.params);
    if (!projectExists(db, id)) throw notFound('Project');
    const body = SaveViewStateRequestSchema.parse(req.body);
    if (!saveViewState(db, id, body.viewState)) throw notFound('Project');
    return reply.status(204).send();
  });
}
