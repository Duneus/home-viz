import type { Mask } from '../types';
import { edt } from './edt';

/**
 * Disk morphology through the exact EDT, O(n) for any radius. The structuring element is {q : |q - p| <= r};
 * `erode ⊆ mask ⊆ dilate` holds for every r >= 0 and r = 0 is the identity.
 */

const copy = (m: Mask): Mask => ({ width: m.width, height: m.height, data: m.data.slice() });

export function erodeDisk(m: Mask, radiusPx: number): Mask {
  if (!(radiusPx > 0)) return copy(m);
  const d = edt(m, 1).data;
  const out = new Uint8Array(m.data.length);
  for (let i = 0; i < out.length; i++) out[i] = m.data[i] === 1 && (d[i] as number) > radiusPx ? 1 : 0;
  return { width: m.width, height: m.height, data: out };
}

export function dilateDisk(m: Mask, radiusPx: number): Mask {
  if (!(radiusPx > 0)) return copy(m);
  const d = edt(m, 0).data;
  const out = new Uint8Array(m.data.length);
  for (let i = 0; i < out.length; i++) out[i] = m.data[i] === 1 || (d[i] as number) <= radiusPx ? 1 : 0;
  return { width: m.width, height: m.height, data: out };
}

export const openDisk = (m: Mask, radiusPx: number): Mask => dilateDisk(erodeDisk(m, radiusPx), radiusPx);
export const closeDisk = (m: Mask, radiusPx: number): Mask => erodeDisk(dilateDisk(m, radiusPx), radiusPx);
