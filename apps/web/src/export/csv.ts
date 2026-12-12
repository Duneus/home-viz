import { notImplemented } from '@hvm/domain';
import type { ExportContext } from './exportItems';

/** R-65: itemsCsv(...) -> Blob (UTF-8 BOM included by the domain) -> download. */
export const exportItemsCsv: (ctx: ExportContext) => Promise<void> = () => notImplemented('exportItemsCsv', 'WP-40');
