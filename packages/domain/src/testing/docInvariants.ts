import { ProjectDocSchema } from '@hvm/shared';
import { isConvex } from '../geom/polygon';
import type { ProjectDoc } from '../model/types';
import { computeWallGeometry } from '../walls/geometry';

function assertFinite(value: unknown, path: string): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`doc invariant: non-finite number at ${path}`);
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) assertFinite(value[i], `${path}[${i}]`);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
  }
}

/**
 * ProjectDocSchema.parse succeeds and computeWallGeometry is finite with convex blockers.
 * Shared by every op-sequence test.
 */
export function assertDocInvariants(doc: ProjectDoc): void {
  ProjectDocSchema.parse(doc);
  const geo = computeWallGeometry(doc.walls, doc.openings);
  for (const [id, solid] of Object.entries(geo.solids)) assertFinite(solid, `solids.${id}`);
  assertFinite(geo.bounds, 'bounds');
  geo.blockers.forEach((b, i) => {
    if (!isConvex(b.polygon, 1e-7)) throw new Error(`doc invariant: blocker ${i} of wall ${b.wallId} is not convex`);
  });
}
