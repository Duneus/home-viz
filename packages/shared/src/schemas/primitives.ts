import type { Range } from '@hvm/domain';
import { WORLD_EXTENT_CM } from '@hvm/domain';
import { z } from 'zod';

/** Every number crossing the wire is finite (NaN and +-Infinity are rejected). */
export const finite = z.number().finite();

/** A finite number inside an inclusive domain range. */
export function ranged(range: Range) {
  return finite.min(range[0]).max(range[1]);
}

/** A finite world coordinate within +-WORLD_EXTENT_CM. */
export const worldCoord = finite.min(-WORLD_EXTENT_CM).max(WORLD_EXTENT_CM);

export const IdSchema = z.string().min(1);
export const IsoDateTimeSchema = z.string().min(1);
export const HexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, 'expected #rrggbb in lower case');

export const Vec3Schema = z.tuple([finite, finite, finite]);
export const QuatSchema = z.tuple([finite, finite, finite, finite]);
