import { notImplemented } from '@hvm/domain';

export interface ImageHeader {
  width: number;
  height: number;
  /** 1..8, 1 = none */
  exifOrientation: number;
}
/** Blob.slice or fs read. */
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array>;

/**
 * PNG IHDR; WebP VP8/VP8L/VP8X; JPEG: walks the marker segments by length (APPn/ICC segments of any size are
 * skipped by reading only their headers) up to SOFn, reading EXIF orientation from APP1 on the way.
 * Width/height are AFTER applying orientation 5-8 (swapped). null => corrupt.
 */
export const readImageHeader: (
  read: ByteReader,
  size: number,
  kind: 'png' | 'jpeg' | 'webp',
) => Promise<ImageHeader | null> = () => notImplemented('readImageHeader', 'WP-02');

export const IMAGE_LIMITS = {
  maxBytes: 100 * 1024 ** 2,
  maxPixels: 150_000_000,
  workingMaxSide: 8000,
  lowResSide: 800,
  pdfMaxSide: 6000,
  pdfDpi: 300,
  thumbMaxSide: 400,
  /** Used by the raster worker before any WebGL context exists. */
  defaultMaxTextureSize: 4096,
} as const;
