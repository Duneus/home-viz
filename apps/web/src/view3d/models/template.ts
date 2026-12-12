import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** One draw call of a model: every triangle that shares a material, merged into a single geometry. */
export interface TemplatePart {
  geometry: BufferGeometry;
  material: Material;
}

/**
 * A model baked into world space of its normalised group (A§7.8): a 1 m wide, 1 m high, 1 m deep unit template when
 * built with 100 x 100 x 100 cm. Placements are instances of it, scaled by (W, H, D) / 100.
 */
export interface ModelTemplate {
  parts: TemplatePart[];
  triangleCount: number;
  /** Box of every part together (metres, template space). */
  bounds: Box3;
}

type Extracted = TemplatePart;

function floatAttribute(source: BufferGeometry['attributes'][string], itemSize: number, fill: number) {
  const out = new Float32Array(source.count * itemSize);
  const comps = Math.min(itemSize, source.itemSize);
  for (let i = 0; i < source.count; i++) {
    for (let c = 0; c < itemSize; c++) {
      out[i * itemSize + c] = c < comps ? source.getComponent(i, c) : fill;
    }
  }
  return new Float32BufferAttribute(out, itemSize);
}

function indexOf(geometry: BufferGeometry, vertexCount: number): Uint32Array {
  if (geometry.index) return Uint32Array.from(geometry.index.array);
  return Uint32Array.from({ length: vertexCount }, (_, i) => i);
}

/** A float-only copy of one mesh's geometry (position, normal, uv, colour) transformed into the group's frame. */
function extract(mesh: Mesh, geometry: BufferGeometry, range: { start: number; count: number } | null): BufferGeometry {
  const position = geometry.getAttribute('position');
  const out = new BufferGeometry();
  out.setAttribute('position', floatAttribute(position, 3, 0));
  const normal = geometry.getAttribute('normal');
  if (normal) out.setAttribute('normal', floatAttribute(normal, 3, 0));
  const uv = geometry.getAttribute('uv');
  if (uv) out.setAttribute('uv', floatAttribute(uv, 2, 0));
  const color = geometry.getAttribute('color');
  if (color) out.setAttribute('color', floatAttribute(color, 3, 1));
  let index = indexOf(geometry, position.count);
  if (range) index = index.slice(range.start, range.start + range.count);
  out.setIndex(new BufferAttribute(index, 1));
  if (!normal) out.computeVertexNormals();
  out.applyMatrix4(mesh.matrixWorld);
  if (mesh.matrixWorld.determinant() < 0) flipWinding(out);
  return out;
}

/** A mirrored transform (negative scale) reverses every triangle; swap two indices of each to compensate. */
function flipWinding(geometry: BufferGeometry): void {
  const index = geometry.index;
  if (!index) return;
  for (let i = 0; i + 2 < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
}

function extractMesh(mesh: Mesh): Extracted[] {
  const { geometry } = mesh;
  if (!geometry.getAttribute('position')) return [];
  if (!Array.isArray(mesh.material)) return [{ geometry: extract(mesh, geometry, null), material: mesh.material }];
  // A multi-material mesh: one extract per group (GLTFLoader never builds these, other sources might).
  return geometry.groups.flatMap((g) => {
    const material = (mesh.material as Material[])[g.materialIndex ?? 0];
    return material ? [{ geometry: extract(mesh, geometry, { start: g.start, count: g.count }), material }] : [];
  });
}

/** Adds the attributes some geometries lack, so a material's geometries can be merged (`mergeGeometries` needs equal sets). */
function unifyAttributes(geometries: BufferGeometry[]): void {
  const wantUv = geometries.some((g) => g.getAttribute('uv'));
  const wantColor = geometries.some((g) => g.getAttribute('color'));
  for (const g of geometries) {
    const count = g.getAttribute('position').count;
    if (wantUv && !g.getAttribute('uv'))
      g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(count * 2), 2));
    if (wantColor && !g.getAttribute('color')) {
      g.setAttribute('color', new Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    }
  }
}

/**
 * Bakes `root` (already normalised: world matrices up to date) into one geometry per material. Twenty multi-mesh
 * models would otherwise cost hundreds of draw calls, doubled by the shadow pass (final review). Skinned meshes are
 * taken in the bind pose, morph targets and animations are ignored.
 */
export function bakeTemplate(root: Object3D): ModelTemplate {
  root.updateMatrixWorld(true);
  const byMaterial = new Map<Material, BufferGeometry[]>();
  root.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    for (const { geometry, material } of extractMesh(o as Mesh)) {
      const list = byMaterial.get(material);
      if (list) list.push(geometry);
      else byMaterial.set(material, [geometry]);
    }
  });
  const parts: TemplatePart[] = [];
  const bounds = new Box3();
  let triangleCount = 0;
  for (const [material, geometries] of byMaterial) {
    unifyAttributes(geometries);
    const merged = geometries.length === 1 ? (geometries[0] ?? null) : mergeGeometries(geometries, false);
    // A failed merge (mixed attribute layouts) keeps the geometries apart: more draw calls, never a wrong picture.
    for (const geometry of merged ? [merged] : geometries) {
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      parts.push({ geometry, material });
      if (geometry.boundingBox) bounds.union(geometry.boundingBox);
      triangleCount += Math.floor((geometry.index?.count ?? 0) / 3);
    }
    if (merged) for (const g of geometries) if (g !== merged) g.dispose();
  }
  return { parts, triangleCount, bounds };
}
