export type SniffedKind = 'png' | 'jpeg' | 'webp' | 'pdf' | 'glb' | 'gltf-json' | 'unknown';

function startsWith(head: Uint8Array, at: number, bytes: readonly number[]): boolean {
  return head.length >= at + bytes.length && bytes.every((b, i) => head[at + i] === b);
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const GLB = [0x67, 0x6c, 0x54, 0x46]; // glTF
const UTF8_BOM = [0xef, 0xbb, 0xbf];

function isJsonWhitespace(byte: number): boolean {
  return byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d;
}

/** Magic bytes; the first 16 bytes suffice. */
export function sniff(head: Uint8Array): SniffedKind {
  if (startsWith(head, 0, PNG)) return 'png';
  if (startsWith(head, 0, JPEG)) return 'jpeg';
  if (startsWith(head, 0, RIFF) && startsWith(head, 8, WEBP)) return 'webp';
  if (startsWith(head, 0, PDF)) return 'pdf';
  if (startsWith(head, 0, GLB)) return 'glb';
  let i = startsWith(head, 0, UTF8_BOM) ? UTF8_BOM.length : 0;
  while (i < head.length && isJsonWhitespace(head[i] as number)) i++;
  if (head[i] === 0x7b) return 'gltf-json'; // '{'
  return 'unknown';
}
