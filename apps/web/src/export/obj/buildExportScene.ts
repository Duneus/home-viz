import { type Id, legendNumbering, type Placement, type Wall, type WallGeometry } from '@hvm/domain';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  type Texture,
} from 'three';
import {
  composeItemBox,
  countModelBoxes,
  countPartInstances,
  fillModelBoxInstances,
  fillPartInstances,
  type PartShape,
} from '../../view3d/geometry/instances';
import { buildWallsGeometry, DEFAULT_SIDE, DEFAULT_TOP } from '../../view3d/geometry/wallsGeometry';
import type { ModelTemplate } from '../../view3d/models/template';
import { disposeExpanded, expandInstances } from './expandInstances';
import { sanitizeName, UniqueNames } from './names';

/** The floor: a rectangle of the ground plane (metres), plain or covered by the plan picture. */
export interface FloorSpec {
  rect: { x0: number; z0: number; x1: number; z1: number };
  /** `settings.floorColor`. */
  color: string;
  /** The plan picture covers (0, 0) to (widthM, depthM) of the ground, top row at z = 0; null = plain colour. */
  plan: { texture: Texture; widthM: number; depthM: number } | null;
}

/**
 * The floor of the export: the apartment's footprint (walls and items, no margin). With the plan picture on the floor
 * (R-53) the quad is cropped to the picture's extent, so the UVs stay inside 0..1.
 */
export function fitFloor(
  bounds: { min: readonly number[]; max: readonly number[] },
  color: string,
  plan: { texture: Texture; widthM: number; depthM: number } | null,
): FloorSpec {
  const rect = { x0: bounds.min[0] ?? 0, z0: bounds.min[2] ?? 0, x1: bounds.max[0] ?? 0, z1: bounds.max[2] ?? 0 };
  if (!plan) return { rect, color, plan: null };
  const cropped = {
    x0: Math.max(rect.x0, 0),
    z0: Math.max(rect.z0, 0),
    x1: Math.min(rect.x1, plan.widthM),
    z1: Math.min(rect.z1, plan.depthM),
  };
  return cropped.x1 - cropped.x0 > 0.01 && cropped.z1 - cropped.z0 > 0.01
    ? { rect: cropped, color, plan }
    : { rect, color, plan: null };
}

/** Everything the export reads from the document, as plain data. */
export interface ObjSceneInput {
  placements: readonly Placement[];
  geometry: WallGeometry;
  walls: Readonly<Record<Id, Wall>>;
  /** Ready model assets by id; a model placement without one is exported as a box of its size. */
  templates: ReadonlyMap<Id, ModelTemplate>;
  floor: FloorSpec;
}

export interface ObjSceneStats {
  /** Items written (placements of the active layout). */
  items: number;
  /** Model placements that are boxes because their file is missing or did not load. */
  placeholders: number;
}

const NO_WARNED: ReadonlySet<Id> = new Set();
const SHAPES: readonly PartShape[] = ['box', 'cylinder'];

/** Per-instance colour on a white standard material, the look of the live scene's instanced procedural items. */
function procedural(): MeshStandardMaterial {
  return new MeshStandardMaterial({ roughness: 0.82, metalness: 0.02 });
}

/** The triangles of `source` (a non-indexed soup with vertex colours) whose vertices have colour `rgb`, without colours. */
function trianglesOfColor(source: BufferGeometry, rgb: readonly [number, number, number]): BufferGeometry | null {
  const soup = source.index ? source.toNonIndexed() : source;
  const position = soup.getAttribute('position');
  const normal = soup.getAttribute('normal');
  const color = soup.getAttribute('color');
  const positions: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i + 2 < position.count; i += 3) {
    if (Math.abs(color.getX(i) - rgb[0]) + Math.abs(color.getY(i) - rgb[1]) + Math.abs(color.getZ(i) - rgb[2]) > 1e-4)
      continue;
    for (let k = 0; k < 3; k++) {
      positions.push(position.getX(i + k), position.getY(i + k), position.getZ(i + k));
      if (normal) normals.push(normal.getX(i + k), normal.getY(i + k), normal.getZ(i + k));
    }
  }
  if (soup !== source) soup.dispose();
  if (positions.length === 0) return null;
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  if (normal) out.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  return out;
}

/** "Walls": the merged wall geometry at full height (never the cutaway), with door, window and passage holes. */
function wallsObject(input: ObjSceneInput, owned: { dispose(): void }[]): Group | null {
  const merged = buildWallsGeometry(input.geometry, input.walls, {
    cutawayHeightCm: null,
    sideColor: DEFAULT_SIDE,
    topColor: DEFAULT_TOP,
  });
  owned.push(merged);
  const group = new Group();
  for (const [name, rgb] of [
    ['Walls_Side', DEFAULT_SIDE],
    ['Walls_Top', DEFAULT_TOP],
  ] as const) {
    const geometry = trianglesOfColor(merged, rgb);
    if (!geometry) continue;
    owned.push(geometry);
    const material = new MeshStandardMaterial({ name, roughness: 0.92, metalness: 0 });
    material.color.setRGB(rgb[0], rgb[1], rgb[2]);
    owned.push(material);
    group.add(new Mesh(geometry, material));
  }
  return group.children.length > 0 ? group : null;
}

/** "Floor": one quad at y = 0, facing up. With a plan picture its UVs follow OBJ's origin (bottom-left). */
function floorObject(floor: FloorSpec, owned: { dispose(): void }[]): Group {
  const { x0, z0, x1, z1 } = floor.rect;
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0]), 3),
  );
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const { plan } = floor;
  if (plan) {
    const uv = (x: number, z: number) => [x / plan.widthM, 1 - z / plan.depthM];
    geometry.setAttribute(
      'uv',
      new BufferAttribute(new Float32Array([...uv(x0, z0), ...uv(x0, z1), ...uv(x1, z1), ...uv(x1, z0)]), 2),
    );
  }
  const material = new MeshStandardMaterial({
    name: 'Floor',
    roughness: 0.95,
    metalness: 0,
    map: plan?.texture ?? null,
  });
  if (!plan) material.color.set(floor.color);
  owned.push(geometry, material);
  const group = new Group();
  group.add(new Mesh(geometry, material));
  return group;
}

/** An export-only InstancedMesh over `geometry` holding `count` instances (matrices, and colours when `tinted`). */
function layer(
  geometry: BufferGeometry,
  material: MeshStandardMaterial,
  count: number,
  tinted: boolean,
): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, count);
  if (tinted) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  return mesh;
}

/**
 * One item as an object of its own: the live scene's instance layers for this one placement, rebuilt off-screen with
 * the same fill functions (so position, rotation and size are exactly what the 3D view shows, minus the warning tint),
 * then every instance expanded to a mesh with its world matrix baked in.
 */
function itemObject(
  p: Placement,
  name: string,
  template: ModelTemplate | null,
  shared: { base: MeshStandardMaterial; geometries: Record<PartShape, BufferGeometry> },
): Group {
  const group = new Group();
  group.name = name;
  const add = (instanced: InstancedMesh) => {
    for (const mesh of expandInstances(instanced)) group.add(mesh);
    instanced.dispose();
  };
  if (p.kind !== 'model' || !template) {
    // catalog and custom boxes: boxes and cylinders; a model without a usable file: its box
    for (const shape of SHAPES) {
      const count = p.kind === 'model' ? (shape === 'box' ? countModelBoxes([p]) : 0) : countPartInstances([p], shape);
      if (count === 0) continue;
      const instanced = layer(shared.geometries[shape], shared.base, count, true);
      const buffers = {
        matrices: instanced.instanceMatrix.array as Float32Array,
        colors: (instanced.instanceColor as InstancedBufferAttribute).array as Float32Array,
      };
      if (p.kind === 'model') fillModelBoxInstances([p], NO_WARNED, buffers);
      else fillPartInstances([p], shape, NO_WARNED, buffers);
      add(instanced);
    }
    return group;
  }
  const matrix = composeItemBox(p, [0, 0, 0], [p.widthCm, p.heightCm, p.depthCm]);
  for (const part of template.parts) {
    const instanced = new InstancedMesh(part.geometry, part.material, 1);
    instanced.setMatrixAt(0, matrix);
    add(instanced);
  }
  return group;
}

/**
 * The export-only scene, one top-level object at a time: "Walls", "Floor", then every placed item (`<Name>_<legend
 * number>`, the numbers of the 2D legend and the CSV). Nothing of the live scene is read or changed: no selection
 * outlines, gizmos, labels, measure overlays, warning tints, ghosts or lights are ever created here. Geometry is cloned
 * per instance and freed when the caller asks for the next object (or abandons the generator).
 */
export function* buildExportObjects(input: ObjSceneInput, stats: ObjSceneStats): Generator<Group> {
  const owned: { dispose(): void }[] = [];
  const names = new UniqueNames();
  const shared = {
    base: procedural(),
    geometries: { box: new BoxGeometry(1, 1, 1), cylinder: new CylinderGeometry(0.5, 0.5, 1, 28) },
  };
  owned.push(shared.base, shared.geometries.box, shared.geometries.cylinder);
  try {
    const walls = wallsObject(input, owned);
    if (walls) {
      walls.name = names.claim('Walls');
      yield walls;
    }
    const floor = floorObject(input.floor, owned);
    floor.name = names.claim('Floor');
    yield floor;

    const numbers = legendNumbering(input.placements);
    const ordered = [...input.placements].sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0));
    for (const p of ordered) {
      const template = p.kind === 'model' && p.modelAssetId ? (input.templates.get(p.modelAssetId) ?? null) : null;
      if (p.kind === 'model' && !template) stats.placeholders++;
      const name = names.claim(`${sanitizeName(p.name)}_${numbers.get(p.id) ?? 0}`);
      const group = itemObject(p, name, template, shared);
      stats.items++;
      try {
        yield group;
      } finally {
        group.traverse((o) => {
          if ((o as Mesh).isMesh) disposeExpanded(o as Mesh);
        });
      }
    }
  } finally {
    for (const o of owned) o.dispose();
  }
}
