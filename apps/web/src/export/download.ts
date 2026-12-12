import { notImplemented } from '@hvm/domain';

/** `<a download>` helper shared by every export; WP-11 implements it (first user: 3D PNG), WP-40 reuses it. */
export const downloadBlob: (blob: Blob, fileName: string) => void = () => notImplemented('downloadBlob', 'WP-11');
