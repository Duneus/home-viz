import { notImplemented } from '@hvm/domain';
import type { LoadReply, LoadRequest } from './raster.protocol';

/** WP-10b: fetch + decode the working raster, build the full bitmap (or tiles), overview and 3D texture bitmaps. */
export const handleLoad: (req: LoadRequest) => Promise<LoadReply> = () => notImplemented('handleLoad', 'WP-10b');
