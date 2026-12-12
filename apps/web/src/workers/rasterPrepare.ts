import { notImplemented } from '@hvm/domain';
import type { PrepareReply, PrepareRequest } from './raster.protocol';

/** WP-10c: decode a dropped image (EXIF orientation), downscale/re-encode if needed, thumbnail, preview bitmap. */
export const handlePrepare: (req: PrepareRequest) => Promise<PrepareReply> = () =>
  notImplemented('handlePrepare', 'WP-10c');
