import type { Quat } from '../model/types';

const S = Math.SQRT1_2;
/** Every component magnitude of an axis-aligned rotation quaternion is one of these (exactly). */
const EXACT = [0, 0.5, S, 1] as const;

function exact(v: number): number {
  const a = Math.abs(v);
  let best = 0;
  for (const e of EXACT) if (Math.abs(a - e) < Math.abs(a - best)) best = e;
  return v < 0 ? -best : best;
}

/** Hamilton product a * b, quaternions as [x, y, z, w]; applies b first, then a. */
function mul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Canonical sign: the first non-zero component (w first) is positive, so q and -q have one representative. */
function canonical(q: Quat): Quat {
  const [x, y, z, w] = q;
  const lead = [w, x, y, z].find((c) => c !== 0) ?? 1;
  const s = lead < 0 ? -1 : 1;
  // `+ 0` turns -0 into 0
  return [x * s + 0, y * s + 0, z * s + 0, w * s + 0];
}

function quarterTurn(axis: 'x' | 'y' | 'z', dir: 1 | -1): Quat {
  const s = dir * S;
  if (axis === 'x') return [s, 0, 0, S];
  if (axis === 'y') return [0, s, 0, S];
  return [0, 0, s, S];
}

function buildOrientations(): Quat[] {
  const list: Quat[] = [[0, 0, 0, 1]];
  for (let i = 0; i < list.length; i++) {
    for (const axis of ['x', 'y', 'z'] as const) {
      const r = mul(quarterTurn(axis, 1), list[i] as Quat);
      const next = canonical(r.map(exact) as Quat);
      if (!list.some((q) => q[0] === next[0] && q[1] === next[1] && q[2] === next[2] && q[3] === next[3])) {
        list.push(next);
      }
    }
  }
  return list;
}

/** The 24 axis-aligned rotations, ORIENTATIONS[0] = identity. Exact components (0, +-1/2, +-sqrt(1/2), +-1). */
export const ORIENTATIONS: readonly Quat[] = Object.freeze(buildOrientations());

/**
 * The member of ORIENTATIONS nearest to `q` by |dot| (q and -q are the same rotation). Kills float drift.
 * A zero or non-finite quaternion snaps to identity.
 */
export function snapToOrientation(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len === 0) return ORIENTATIONS[0] as Quat;
  let best = ORIENTATIONS[0] as Quat;
  let bestDot = -1;
  for (const o of ORIENTATIONS) {
    const d = Math.abs(o[0] * q[0] + o[1] * q[1] + o[2] * q[2] + o[3] * q[3]) / len;
    if (d > bestDot) {
      bestDot = d;
      best = o;
    }
  }
  return best;
}

/**
 * One button press: 90 deg about a WORLD axis, applied after the previous ones: q' = r * q. Result is snapped to
 * the nearest member of ORIENTATIONS by |dot| (q and -q are the same rotation; kills float drift).
 */
export function rotateOrientation(q: Quat, axis: 'x' | 'y' | 'z', dir: 1 | -1): Quat {
  return snapToOrientation(mul(quarterTurn(axis, dir), snapToOrientation(q)));
}
