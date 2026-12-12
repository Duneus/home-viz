import type { FastifyRequest } from 'fastify';
import type { ZodType } from 'zod';
import { AppError, invalid } from '../errors';
import { discard, type ReceivedFile, receiveFile } from '../storage/upload';

export interface FileSpec {
  maxBytes: number;
  required: boolean;
}

export interface MultipartSpec<M> {
  /** The `meta` field: JSON, validated before any file is streamed to disk. */
  meta: ZodType<M>;
  files: Readonly<Record<string, FileSpec>>;
  tmpDir: string;
}

export interface MultipartUpload<M> {
  meta: M;
  files: Readonly<Record<string, ReceivedFile | undefined>>;
}

/**
 * Reads a multipart request (A§8.6): `meta` must come first, then the named files, each streamed to tmp/ with its
 * size limit enforced. On any error every tmp file received so far is removed. After a successful return the caller
 * owns the tmp files and must `discard` whatever it did not move into place.
 */
export async function receiveMultipart<M>(req: FastifyRequest, spec: MultipartSpec<M>): Promise<MultipartUpload<M>> {
  if (!req.isMultipart()) {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Expected multipart/form-data.');
  }
  const received: Record<string, ReceivedFile | undefined> = {};
  let meta: M | undefined;
  try {
    for await (const part of req.parts()) {
      if (part.type === 'field') {
        if (part.fieldname !== 'meta') throw invalid(`Unexpected field "${part.fieldname}".`);
        if (meta !== undefined) throw invalid('Duplicate "meta" field.');
        if (part.valueTruncated) throw new AppError('PAYLOAD_TOO_LARGE', '"meta" is too large.');
        meta = spec.meta.parse(parseJson(String(part.value)));
        continue;
      }
      const fileSpec = spec.files[part.fieldname];
      if (!fileSpec) throw invalid(`Unexpected file field "${part.fieldname}".`);
      if (meta === undefined) throw invalid('The "meta" field must be sent before any file.');
      if (received[part.fieldname]) throw invalid(`Duplicate file field "${part.fieldname}".`);
      received[part.fieldname] = await receiveFile(part.file, {
        field: part.fieldname,
        filename: part.filename,
        tmpDir: spec.tmpDir,
        maxBytes: fileSpec.maxBytes,
      });
    }
    if (meta === undefined) throw invalid('Missing "meta" field.');
    for (const [field, fileSpec] of Object.entries(spec.files)) {
      if (fileSpec.required && !received[field]) throw invalid(`Missing file "${field}".`);
    }
    return { meta, files: received };
  } catch (e) {
    await discard(Object.values(received));
    throw e;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw invalid('"meta" is not valid JSON.');
  }
}
