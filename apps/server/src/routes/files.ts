import fs from 'node:fs';
import { routePatterns } from '@hvm/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { notFound } from '../errors';
import { type Bucket, BUCKETS, contentTypeOf, FILE_NAME_PATTERNS } from '../storage/files';

const isBucket = (value: string): value is Bucket => (BUCKETS as readonly string[]).includes(value);

/**
 * GET /api/files/:bucket/:file. Only names the server generates can match, so no traversal is possible; anything
 * else is a plain 404. File names are content-stable ids, hence the immutable cache header.
 */
export function registerFileRoutes(app: FastifyInstance, { data }: AppContext): void {
  app.get(routePatterns.file, async (req, reply) => {
    const { bucket, file } = req.params as { bucket: string; file: string };
    if (!isBucket(bucket) || !FILE_NAME_PATTERNS[bucket].test(file)) throw notFound('File');
    const fullPath = data.path(bucket, file);
    let size: number;
    try {
      const stat = await fs.promises.stat(fullPath);
      if (!stat.isFile()) throw notFound('File');
      size = stat.size;
    } catch {
      throw notFound('File');
    }
    return reply
      .header('Content-Type', contentTypeOf(file))
      .header('Content-Length', size)
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(fs.createReadStream(fullPath));
  });
}
