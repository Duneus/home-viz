import fs from 'node:fs';
import path from 'node:path';
import type { ByteReader, FileBucket } from '@hvm/shared';

export type Bucket = FileBucket;
export const BUCKETS: readonly Bucket[] = ['plans', 'models', 'thumbs'];

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** Names the server itself generates (A§8.5); anything else cannot be served, which rules out traversal. */
export const FILE_NAME_PATTERNS: Readonly<Record<Bucket, RegExp>> = {
  plans: new RegExp(`^${UUID}(\\.raster)?\\.(png|jpg|webp|pdf)$`),
  models: new RegExp(`^${UUID}\\.(glb|gltf)$`),
  thumbs: new RegExp(`^(project|model)-${UUID}\\.png$`),
};
export const UUID_PATTERN = new RegExp(`^${UUID}$`);

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
};
export function contentTypeOf(file: string): string {
  return CONTENT_TYPES[file.slice(file.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
}

/** The data directory layout of A§8.5. */
export class DataDir {
  readonly dbPath: string;
  readonly tmpDir: string;

  constructor(readonly root: string) {
    this.dbPath = path.join(root, 'app.db');
    this.tmpDir = path.join(root, 'tmp');
  }

  dir(bucket: Bucket): string {
    return path.join(this.root, bucket);
  }

  path(bucket: Bucket, file: string): string {
    return path.join(this.dir(bucket), file);
  }

  /** Creates the directory tree and empties tmp/ (in-flight uploads of a previous run are garbage). */
  prepare(): void {
    for (const dir of [this.root, this.tmpDir, ...BUCKETS.map((b) => this.dir(b))]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    for (const name of fs.readdirSync(this.tmpDir)) fs.rmSync(path.join(this.tmpDir, name), { force: true });
  }

  /** Moves a finished tmp file into its bucket (same filesystem, so atomic). */
  async place(tmpPath: string, bucket: Bucket, file: string): Promise<void> {
    await fs.promises.rename(tmpPath, this.path(bucket, file));
  }

  /** Best effort: a file that cannot be removed is only logged by the caller. */
  async remove(bucket: Bucket, file: string | null | undefined): Promise<Error | null> {
    if (!file) return null;
    try {
      await fs.promises.rm(this.path(bucket, file), { force: true });
      return null;
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }
}

/** A ByteReader over a file on disk, closed by the returned `close`. */
export async function openByteReader(
  file: string,
): Promise<{ read: ByteReader; size: number; close(): Promise<void> }> {
  const handle = await fs.promises.open(file, 'r');
  const { size } = await handle.stat();
  return {
    size,
    read: async (offset, length) => {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      return buffer.subarray(0, bytesRead);
    },
    close: () => handle.close(),
  };
}
