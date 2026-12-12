import { notImplemented } from '../model/errors';
import type { ProjectDoc } from '../model/types';

/** ProjectDocSchema.parse succeeds and computeWallGeometry is finite. Shared by every op-sequence test. */
export const assertDocInvariants: (doc: ProjectDoc) => void = () => notImplemented('assertDocInvariants', 'WP-01');
