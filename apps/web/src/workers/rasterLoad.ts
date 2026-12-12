import type { FromRasterWorker, LoadReply, LoadRequest } from './raster.protocol';

/** Longest side of the overview bitmap drawn below zoom 0.25 (A§7.6). */
export const OVERVIEW_MAX_SIDE = 2048;
/** Edge of one tile when spike S1 forces tiling. */
export const TILE_SIZE = 2048;

export class RasterLoadError extends Error {
  constructor(
    readonly code: 'decode-failed' | 'fetch-failed',
    message: string,
  ) {
    super(message);
    this.name = 'RasterLoadError';
  }
}

export interface ResizedSize {
  width: number;
  height: number;
  /** Resized px per source px. */
  scale: number;
}

/** `src` shrunk (never enlarged) so that its longest side is at most `maxSide`. */
export function fitMaxSide(width: number, height: number, maxSide: number): ResizedSize {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

/** The tile grid of a `width` x `height` raster; edge tiles are smaller. */
export function tileGrid(
  width: number,
  height: number,
  tileSize: number,
): { col: number; row: number; sx: number; sy: number; sw: number; sh: number }[] {
  const tiles = [];
  for (let row = 0; row * tileSize < height; row++) {
    for (let col = 0; col * tileSize < width; col++) {
      const sx = col * tileSize;
      const sy = row * tileSize;
      tiles.push({ col, row, sx, sy, sw: Math.min(tileSize, width - sx), sh: Math.min(tileSize, height - sy) });
    }
  }
  return tiles;
}

/** The bitmaps of a reply, for the postMessage transfer list (they move to the main thread, never copy). */
export function transferListOf(reply: FromRasterWorker): ImageBitmap[] {
  if (reply.type === 'loaded') {
    const full = reply.full.kind === 'single' ? [reply.full.bitmap] : reply.full.tiles.map((t) => t.bitmap);
    return [...full, reply.overview.bitmap, reply.texture.bitmap];
  }
  if (reply.type === 'prepared') return [reply.preview];
  return [];
}

async function fetchBlob(url: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new RasterLoadError('fetch-failed', e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) throw new RasterLoadError('fetch-failed', `${res.status} ${res.statusText}`);
  return res.blob();
}

/**
 * Fetch + decode the working raster in the worker: ONE full-resolution bitmap (or 2048 px tiles when `tiled`), an
 * overview of at most 2048 px, and a vertically flipped 3D texture of at most `maxTextureSize` px (A§7.6, A§7.8).
 */
export async function handleLoad(req: LoadRequest): Promise<LoadReply> {
  const blob = await fetchBlob(req.url);
  let source: ImageBitmap;
  try {
    source = await createImageBitmap(blob);
  } catch (e) {
    throw new RasterLoadError('decode-failed', e instanceof Error ? e.message : String(e));
  }
  const { width, height } = source;
  try {
    const overviewSize = fitMaxSide(width, height, OVERVIEW_MAX_SIDE);
    const textureSize = fitMaxSide(width, height, req.maxTextureSize);
    const resize = (size: ResizedSize, flip: boolean) =>
      createImageBitmap(source, {
        resizeWidth: size.width,
        resizeHeight: size.height,
        resizeQuality: 'high',
        ...(flip ? { imageOrientation: 'flipY' as const } : {}),
      });
    const [overview, texture] = await Promise.all([resize(overviewSize, false), resize(textureSize, true)]);

    let full: LoadReply['full'];
    if (req.tiled) {
      const tiles = await Promise.all(
        tileGrid(width, height, TILE_SIZE).map(async (t) => ({
          col: t.col,
          row: t.row,
          bitmap: await createImageBitmap(source, t.sx, t.sy, t.sw, t.sh),
        })),
      );
      source.close();
      full = { kind: 'tiles', tileSize: TILE_SIZE, tiles };
    } else {
      full = { kind: 'single', bitmap: source };
    }
    return {
      type: 'loaded',
      reqId: req.reqId,
      widthPx: width,
      heightPx: height,
      full,
      overview: { bitmap: overview, scale: overviewSize.scale },
      texture: { bitmap: texture, scale: textureSize.scale },
    };
  } catch (e) {
    source.close();
    throw e instanceof RasterLoadError
      ? e
      : new RasterLoadError('decode-failed', e instanceof Error ? e.message : String(e));
  }
}
