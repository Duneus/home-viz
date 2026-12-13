import {
  type BufferGeometry,
  Color,
  type InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
} from 'three';

const scratch = new Matrix4();
const instanceColor = new Color();

/** A triangle in a mirrored transform faces the other way: swap two vertices of each so the front side stays outside. */
function flipWinding(geometry: BufferGeometry): void {
  const index = geometry.getIndex();
  if (index) {
    for (let i = 0; i + 2 < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    return;
  }
  for (const attribute of Object.values(geometry.attributes)) {
    for (let i = 0; i + 2 < attribute.count; i += 3) {
      for (let c = 0; c < attribute.itemSize; c++) {
        const b = attribute.getComponent(i + 1, c);
        attribute.setComponent(i + 1, c, attribute.getComponent(i + 2, c));
        attribute.setComponent(i + 2, c, b);
      }
    }
  }
}

/**
 * Instance `index` of `source` as a plain mesh of its own: a clone of the geometry with the instance matrix and the
 * mesh's world matrix applied (world space, identity transform), and, when the instances carry colours, a material
 * clone tinted by it. The source is not touched. `disposeExpanded` frees what this allocated; the source's own
 * geometry and material are shared and stay with it. three's OBJExporter writes an InstancedMesh as its base geometry
 * only, so every instance has to become a mesh before it is exported.
 */
export function expandInstance(source: InstancedMesh, index: number): Mesh {
  source.updateWorldMatrix(true, false);
  source.getMatrixAt(index, scratch);
  scratch.premultiply(source.matrixWorld);

  const geometry = source.geometry.clone();
  geometry.applyMatrix4(scratch);
  if (scratch.determinant() < 0) flipWinding(geometry);

  let material: Material | Material[] = source.material;
  if (source.instanceColor && !Array.isArray(material)) {
    const tinted = material.clone() as MeshStandardMaterial;
    instanceColor.fromArray(source.instanceColor.array, index * 3);
    tinted.color.multiply(instanceColor);
    tinted.userData.exportClone = true;
    material = tinted;
  }
  const mesh = new Mesh(geometry, material);
  mesh.name = `${source.name}_${index}`;
  return mesh;
}

/** Every instance (`count`, not the capacity) of `source` as its own mesh. */
export function expandInstances(source: InstancedMesh): Mesh[] {
  return Array.from({ length: source.count }, (_, i) => expandInstance(source, i));
}

/** Frees the clones `expandInstance` made: the geometry, and the material when it was tinted for the instance. */
export function disposeExpanded(mesh: Mesh): void {
  mesh.geometry.dispose();
  const material = mesh.material;
  if (!Array.isArray(material) && material.userData.exportClone === true) material.dispose();
}
