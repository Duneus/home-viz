import { buildParts, type Id, type Part, type Placement } from '@hvm/domain';
import { Color, Matrix4, Quaternion, Vector3 } from 'three';

/** The two unit solids every procedural part is an instance of (a 1 m box, a cylinder of 1 m diameter and height). */
export type PartShape = Part['shape'];

/** Tint (R-50) a warned item is lerped toward, and how far. */
const WARNING_COLOR = new Color('#e5484d');
const WARNING_MIX = 0.6;

/** Parts depend only on kind, type and size: cache them per placement object (immer keeps untouched ones stable). */
const partsCache = new WeakMap<Placement, readonly Part[]>();

export function partsOf(p: Placement): readonly Part[] {
  let parts = partsCache.get(p);
  if (!parts) {
    parts = buildParts(p);
    partsCache.set(p, parts);
  }
  return parts;
}

const scratchPos = new Vector3();
const scratchQuat = new Quaternion();
const scratchScale = new Vector3();
const scratchMatrix = new Matrix4();
const Y_AXIS = new Vector3(0, 1, 0);
const scratchColor = new Color();

/**
 * World matrix (metres, Y up) of an item-local box: `T(item) * Ry(-theta) * T(center) * S(size)`, with the item at
 * plan (x, y) cm and `elevationCm`, rotated clockwise on screen by theta (plan rotation -> `rotation.y = -theta`),
 * and the box given by its centre and size in the item-local frame in cm (+z = front = plan local +y).
 */
export function composeItemBox(
  p: Pick<Placement, 'xCm' | 'yCm' | 'elevationCm' | 'rotationDeg'>,
  center: readonly [number, number, number],
  size: readonly [number, number, number],
  target: Matrix4 = scratchMatrix,
): Matrix4 {
  const phi = (-p.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  // R_y(phi) applied to the local centre (three.js: x' = x cos + z sin, z' = -x sin + z cos).
  scratchPos.set(
    (p.xCm + center[0] * cos + center[2] * sin) / 100,
    (p.elevationCm + center[1]) / 100,
    (p.yCm - center[0] * sin + center[2] * cos) / 100,
  );
  scratchQuat.setFromAxisAngle(Y_AXIS, phi);
  scratchScale.set(size[0] / 100, size[1] / 100, size[2] / 100);
  return target.compose(scratchPos, scratchQuat, scratchScale);
}

/** Linear-RGB instance colour: the item colour times the part shade, lerped toward red when warned. */
export function partColor(hex: string, shade: number, warned: boolean, target: Color = scratchColor): Color {
  target.set(hex).multiplyScalar(shade);
  if (warned) target.lerp(WARNING_COLOR, WARNING_MIX);
  return target;
}

/** Number of instances of `shape` the placements need. */
export function countPartInstances(placements: readonly Placement[], shape: PartShape): number {
  let n = 0;
  for (const p of placements) for (const part of partsOf(p)) if (part.shape === shape) n++;
  return n;
}

export interface InstanceBuffers {
  /** 16 floats per instance (column-major, `InstancedMesh.instanceMatrix`). */
  matrices: Float32Array;
  /** 3 floats per instance (`InstancedMesh.instanceColor`). */
  colors: Float32Array;
}

/** Writes every part of `shape` into the buffers (capacity must suffice) and returns the instance count. */
export function fillPartInstances(
  placements: readonly Placement[],
  shape: PartShape,
  warned: ReadonlySet<Id>,
  out: InstanceBuffers,
): number {
  let n = 0;
  for (const p of placements) {
    const isWarned = warned.has(p.id);
    for (const part of partsOf(p)) {
      if (part.shape !== shape) continue;
      composeItemBox(p, part.center, part.size).toArray(out.matrices, n * 16);
      partColor(p.color, part.shade, isWarned).toArray(out.colors, n * 3);
      n++;
    }
  }
  return n;
}

/** Model placements as plain W x D x H boxes (until WP-41 renders the GLBs): one instance of the unit box each. */
export function fillModelBoxInstances(
  placements: readonly Placement[],
  warned: ReadonlySet<Id>,
  out: InstanceBuffers,
): number {
  let n = 0;
  for (const p of placements) {
    if (p.kind !== 'model') continue;
    composeItemBox(p, [0, p.heightCm / 2, 0], [p.widthCm, p.heightCm, p.depthCm]).toArray(out.matrices, n * 16);
    partColor(p.color, 1, warned.has(p.id)).toArray(out.colors, n * 3);
    n++;
  }
  return n;
}

export function countModelBoxes(placements: readonly Placement[]): number {
  let n = 0;
  for (const p of placements) if (p.kind === 'model') n++;
  return n;
}
