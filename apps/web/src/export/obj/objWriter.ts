import { type BufferGeometry, Matrix3, type Mesh, type Object3D, Vector2, Vector3 } from 'three';
import { fmt, type MaterialRegistry } from './materials';

export interface ObjStats {
  objects: number;
  vertices: number;
  triangles: number;
}

/**
 * Writes Wavefront OBJ text, one `o` object per top-level child, each holding every mesh below it (one `usemtl` run
 * per mesh), in metres, Y up, with each mesh's world matrix applied. three's OBJExporter is not used because it cannot
 * switch materials inside an object (an item of several parts, a wall with sides and tops), writes no `mtllib`, and
 * adds per-vertex colours as a non-standard extension. Vertices are not shared between meshes; every mesh keeps its
 * own `v`, `vt` and `vn` runs, so the face indices are plain running offsets.
 *
 * Text comes out in chunks (one object each) so a caller can interleave other work. `objects` is pulled lazily and the
 * caller may free an object as soon as the next one is requested.
 */
export function* writeObj(
  header: readonly string[],
  mtlFile: string,
  objects: Iterable<Object3D>,
  materials: MaterialRegistry,
  stats: ObjStats = { objects: 0, vertices: 0, triangles: 0 },
): Generator<string, ObjStats> {
  yield `${[...header.map((h) => `# ${h}`), `mtllib ${mtlFile}`].join('\n')}\n`;
  const offsets = { v: 0, vt: 0, vn: 0 };
  for (const object of objects) {
    object.updateMatrixWorld(true);
    const out = [`o ${object.name}`];
    object.traverse((child) => {
      if ((child as Mesh).isMesh) writeMesh(child as Mesh, materials, offsets, out, stats);
    });
    stats.objects++;
    yield `${out.join('\n')}\n`;
  }
  return stats;
}

const v3 = new Vector3();
const v2 = new Vector2();
const normalMatrix = new Matrix3();

function writeMesh(
  mesh: Mesh,
  materials: MaterialRegistry,
  offsets: { v: number; vt: number; vn: number },
  out: string[],
  stats: ObjStats,
): void {
  const geometry = mesh.geometry as BufferGeometry;
  const position = geometry.getAttribute('position');
  if (!position) return;
  const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const uvTexture = materials.textureOf(list[0] ?? (mesh.material as never));
  const uv = uvTexture ? geometry.getAttribute('uv') : undefined;
  const flipV = uv !== undefined && uvTexture?.flipY === false; // glTF: v runs downwards, OBJ: upwards
  const normal = geometry.getAttribute('normal');
  const matrix = mesh.matrixWorld;
  const mirrored = matrix.determinant() < 0;

  for (let i = 0; i < position.count; i++) {
    v3.fromBufferAttribute(position, i).applyMatrix4(matrix);
    out.push(`v ${fmt(v3.x)} ${fmt(v3.y)} ${fmt(v3.z)}`);
  }
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      v2.set(uv.getX(i), uv.getY(i));
      out.push(`vt ${fmt(v2.x, 6)} ${fmt(flipV ? 1 - v2.y : v2.y, 6)}`);
    }
  }
  if (normal) {
    normalMatrix.getNormalMatrix(matrix);
    for (let i = 0; i < normal.count; i++) {
      v3.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      out.push(`vn ${fmt(v3.x, 4)} ${fmt(v3.y, 4)} ${fmt(v3.z, 4)}`);
    }
  }

  const ref = (i: number): string => {
    const p = offsets.v + i + 1;
    if (uv && normal) return `${p}/${offsets.vt + i + 1}/${offsets.vn + i + 1}`;
    if (uv) return `${p}/${offsets.vt + i + 1}`;
    return normal ? `${p}//${offsets.vn + i + 1}` : String(p);
  };
  const index = geometry.getIndex();
  const total = index ? index.count : position.count;
  const ranges = Array.isArray(mesh.material)
    ? geometry.groups.map((g) => ({
        start: g.start,
        count: Math.min(g.count, total - g.start),
        material: list[g.materialIndex ?? 0],
      }))
    : [{ start: 0, count: total, material: list[0] }];
  for (const { start, count, material } of ranges) {
    if (!material) continue;
    out.push(`usemtl ${materials.nameOf(material)}`);
    const at = (k: number) => (index ? index.getX(k) : k);
    for (let k = start; k + 2 < start + count; k += 3) {
      const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
      out.push(mirrored ? `f ${ref(a)} ${ref(c)} ${ref(b)}` : `f ${ref(a)} ${ref(b)} ${ref(c)}`);
    }
    stats.triangles += Math.floor(count / 3);
  }

  offsets.v += position.count;
  if (uv) offsets.vt += uv.count;
  if (normal) offsets.vn += normal.count;
  stats.vertices += position.count;
}
