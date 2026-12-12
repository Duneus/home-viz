import { checkGltfJson, type ImageHeader, readGlbJson, readImageHeader, sniff } from '@hvm/shared';
import { AppError } from '../errors';
import { openByteReader } from './files';
import type { ReceivedFile } from './upload';

/** Largest JSON chunk we will read from a GLB for the structural check. */
const MAX_GLB_JSON_BYTES = 32 * 1024 * 1024;

const fileInvalid = (message: string, details: Record<string, unknown>) =>
  new AppError('FILE_INVALID', message, details);

/** Header of a PNG/JPEG/WebP file on disk; 422 when it is corrupt. */
export async function readHeaderOf(file: ReceivedFile, kind: 'png' | 'jpeg' | 'webp'): Promise<ImageHeader> {
  const reader = await openByteReader(file.tmpPath);
  try {
    const header = await readImageHeader(reader.read, reader.size, kind);
    if (!header)
      throw fileInvalid(`"${file.field}" is not a readable ${kind.toUpperCase()} image.`, { reason: 'corrupt-header' });
    return header;
  } finally {
    await reader.close();
  }
}

/** A PNG whose longest side is at most `maxSide` (raster and thumbnails). */
export async function checkPng(file: ReceivedFile, maxSide: number): Promise<ImageHeader> {
  if (sniff(file.head) !== 'png') {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', `"${file.field}" must be a PNG image.`);
  }
  const header = await readHeaderOf(file, 'png');
  if (Math.max(header.width, header.height) > maxSide) {
    throw fileInvalid(`"${file.field}" is larger than ${maxSide} px.`, {
      reason: 'too-large',
      width: header.width,
      height: header.height,
      maxSide,
    });
  }
  return header;
}

/** Structural checks only; full parsing happens in the browser before upload (A§8.6). Returns the stored format. */
export async function inspectModel(file: ReceivedFile): Promise<'glb' | 'gltf'> {
  const kind = sniff(file.head);
  if (kind !== 'glb' && kind !== 'gltf-json') {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'The model must be a GLB or glTF file.');
  }
  const reader = await openByteReader(file.tmpPath);
  try {
    let json: unknown;
    if (kind === 'glb') {
      const header = await reader.read(0, 20);
      const declaredLength =
        header.length >= 12 ? new DataView(header.buffer, header.byteOffset).getUint32(8, true) : 0;
      const jsonLength = header.length >= 20 ? new DataView(header.buffer, header.byteOffset).getUint32(12, true) : 0;
      if (declaredLength > reader.size || jsonLength > MAX_GLB_JSON_BYTES || 20 + jsonLength > reader.size) {
        throw fileInvalid('The GLB file is truncated or corrupt.', { reason: 'corrupt' });
      }
      json = readGlbJson(await reader.read(0, 20 + jsonLength));
    } else {
      try {
        json = JSON.parse(new TextDecoder().decode(await reader.read(0, reader.size)));
      } catch {
        json = null;
      }
    }
    if (json === null || json === undefined) {
      throw fileInvalid('The model file is not valid glTF.', { reason: 'corrupt' });
    }
    const check = checkGltfJson(json);
    if (!check.ok) {
      throw fileInvalid(describe(check.reason, check.extension), {
        reason: check.reason,
        ...(check.extension ? { extension: check.extension } : {}),
      });
    }
    return kind === 'glb' ? 'glb' : 'gltf';
  } finally {
    await reader.close();
  }
}

function describe(reason: string | undefined, extension: string | undefined): string {
  switch (reason) {
    case 'external-refs':
      return 'The glTF file references external files; use a self-contained GLB or embed the data.';
    case 'unsupported-extension':
      return `The model requires the unsupported glTF extension ${extension}.`;
    default:
      return 'The model is not a glTF 2.0 file.';
  }
}
