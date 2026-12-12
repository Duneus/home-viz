import { randomUUID } from 'node:crypto';
import { type CreateDetectionRunResponse, DetectionRunInputSchema, routePatterns } from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { notFound } from '../errors';
import { insertDetectionRun } from '../repos/detectionRuns';
import { projectExists } from '../repos/projects';
import { idParam } from './params';

export function registerDetectionRoutes(app: FastifyInstance, { db }: AppContext): void {
  app.post(routePatterns.projectDetectionRuns, async (req, reply): Promise<CreateDetectionRunResponse> => {
    const projectId = idParam(req.params);
    if (!projectExists(db, projectId)) throw notFound('Project');
    const run = DetectionRunInputSchema.parse(req.body);
    const id = randomUUID();
    insertDetectionRun(db, id, projectId, run, new Date().toISOString());
    return reply.status(201).send({ id });
  });
}
