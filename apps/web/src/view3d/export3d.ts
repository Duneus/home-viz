import { notImplemented } from '@hvm/domain';
import type { ExportContext } from '../export/exportItems';

/** R-64: render the current camera into a WebGLRenderTarget at 1x/2x/4x (capped) and download the PNG. */
export const export3dPng: (ctx: ExportContext) => Promise<void> = () => notImplemented('export3dPng', 'WP-11');
