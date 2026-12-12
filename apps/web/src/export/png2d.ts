import { notImplemented } from '@hvm/domain';
import type { ExportContext } from './exportItems';

/** R-63: headless PlanRenderer on an OffscreenCanvas with decor, 1/2/4 px per cm, capped at 8000 px. */
export const export2dPng: (ctx: ExportContext) => Promise<void> = () => notImplemented('export2dPng', 'WP-40');
