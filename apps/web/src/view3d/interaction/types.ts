import type { Vec3 } from '@hvm/domain';

/** Ray in the three.js frame (metres, Y-up). */
export interface Ray3 {
  origin: Vec3;
  dir: Vec3;
}
