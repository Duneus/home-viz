import { notImplemented } from '@hvm/domain';

export type SniffedKind = 'png' | 'jpeg' | 'webp' | 'pdf' | 'glb' | 'gltf-json' | 'unknown';

/** Magic bytes; the first 16 bytes suffice. */
export const sniff: (head: Uint8Array) => SniffedKind = () => notImplemented('sniff', 'WP-02');
