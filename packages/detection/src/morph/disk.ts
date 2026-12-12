import { notImplemented } from '@hvm/domain';
import type { Mask } from '../types';

const WP = 'WP-04b';

export const erodeDisk: (m: Mask, radiusPx: number) => Mask = () => notImplemented('erodeDisk', WP);
export const dilateDisk: (m: Mask, radiusPx: number) => Mask = () => notImplemented('dilateDisk', WP);
export const openDisk: (m: Mask, radiusPx: number) => Mask = () => notImplemented('openDisk', WP);
export const closeDisk: (m: Mask, radiusPx: number) => Mask = () => notImplemented('closeDisk', WP);
