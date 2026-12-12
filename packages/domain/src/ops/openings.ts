import { notImplemented } from '../model/errors';
import type { Id, Opening, ProjectDoc } from '../model/types';
import type { StructureReport } from './walls';

const WP = 'WP-06';

/** fitOpening into the clear span with >= 5 cm gaps; DomainError('NO_ROOM') if it cannot fit at >= 30 cm. */
export const placeOpening: (doc: ProjectDoc, opening: Opening) => StructureReport = () =>
  notImplemented('placeOpening', WP);
export type OpeningPatch = Partial<
  Pick<Opening, 'offsetCm' | 'widthCm' | 'heightCm' | 'sillCm' | 'type' | 'status' | 'hinge' | 'swing'>
>;
export const updateOpening: (doc: ProjectDoc, id: Id, patch: OpeningPatch) => StructureReport = () =>
  notImplemented('updateOpening', WP);
