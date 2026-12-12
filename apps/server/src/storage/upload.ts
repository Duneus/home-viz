import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AppError } from '../errors';

/** A fully received upload sitting in tmp/ (A§8.5). Discard it unless it was moved into place. */
export interface ReceivedFile {
  field: string;
  /** Client file name, reduced to a harmless display string. */
  filename: string;
  tmpPath: string;
  size: number;
  sha256: string;
  /** First 16 bytes, for sniffing. */
  head: Uint8Array;
}

const HEAD_BYTES = 16;

function safeDisplayName(raw: string | undefined): string {
  const base = path.basename((raw ?? '').replaceAll('\\', '/'));
  const cleaned = Array.from(base)
    .filter((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f)
    .join('');
  return cleaned.slice(0, 200) || 'file';
}

/**
 * Streams `source` to tmp/<uuid>.part while hashing and counting. Exceeding `maxBytes` (or the multipart plugin's own
 * truncation) rejects with 413 and removes the partial file.
 */
export async function receiveFile(
  source: NodeJS.ReadableStream & { truncated?: boolean },
  opts: { field: string; filename: string | undefined; tmpDir: string; maxBytes: number },
): Promise<ReceivedFile> {
  const tmpPath = path.join(opts.tmpDir, `${randomUUID()}.part`);
  const hash = createHash('sha256');
  const head = Buffer.alloc(HEAD_BYTES);
  let size = 0;
  const tooLarge = () => new AppError('PAYLOAD_TOO_LARGE', `"${opts.field}" exceeds ${opts.maxBytes} bytes.`);

  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (size < HEAD_BYTES) chunk.copy(head, size, 0, Math.min(chunk.length, HEAD_BYTES - size));
      size += chunk.length;
      if (size > opts.maxBytes) return callback(tooLarge());
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(source, meter, fs.createWriteStream(tmpPath));
    if (source.truncated) throw tooLarge();
  } catch (e) {
    await fs.promises.rm(tmpPath, { force: true });
    throw e;
  }
  return {
    field: opts.field,
    filename: safeDisplayName(opts.filename),
    tmpPath,
    size,
    sha256: hash.digest('hex'),
    head: new Uint8Array(head.subarray(0, Math.min(size, HEAD_BYTES))),
  };
}

export async function discard(files: Iterable<ReceivedFile | undefined>): Promise<void> {
  for (const f of files) if (f) await fs.promises.rm(f.tmpPath, { force: true });
}
