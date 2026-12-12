// biome-ignore lint/style/noRestrictedImports: the tests read the committed GLB fixtures from disk
import fs from 'node:fs';
// biome-ignore lint/style/noRestrictedImports: see above
import path from 'node:path';
import { ORIENTATIONS, prefillDims, type Quat, rotateOrientation } from '@hvm/domain';
import {
  Bone,
  Box3,
  BoxGeometry,
  BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { buildTemplate, UNIT_DIMS } from '../src/view3d/models/cache';
import {
  buildNormalized,
  countTriangles,
  GlbLoadError,
  loadGltf,
  orientedBox,
  prepareScene,
} from '../src/view3d/models/normalize';
import { bakeTemplate } from '../src/view3d/models/template';

const IDENTITY = ORIENTATIONS[0] as Quat;
const GLB_DIR = path.resolve(import.meta.dirname, '../../../e2e/fixtures/files/glb');
const bytesOf = (name: string): ArrayBuffer => {
  const b = fs.readFileSync(path.join(GLB_DIR, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const sizeOf = (box: { min: number[]; max: number[] }) => box.max.map((v, i) => v - (box.min[i] ?? 0));
const close = (a: readonly number[], b: readonly number[], eps = 1e-5) => {
  expect(a).toHaveLength(b.length);
  for (const [i, v] of a.entries()) expect(v).toBeCloseTo(b[i] ?? Number.NaN, -Math.log10(eps));
};

/** A box of x 0.4, y 0.6, z 1.0 m (a Z-up chair-like blob): not symmetric, so every orientation is distinguishable. */
function zUpGroup(): Group {
  const root = new Group();
  const mesh = new Mesh(new BoxGeometry(0.4, 0.6, 1.0), new MeshStandardMaterial());
  mesh.position.set(3, 2, 5); // far from the origin: normalisation must recentre it
  root.add(mesh);
  root.updateMatrixWorld(true);
  return root;
}

describe('orientedBox and buildNormalized', () => {
  it('measures the model as is for the identity orientation', () => {
    const box = orientedBox(zUpGroup(), IDENTITY);
    close(sizeOf(box), [0.4, 0.6, 1.0]);
    close(box.min, [2.8, 1.7, 4.5]);
  });

  it('a Z-up model stands up with "X -90" (Z becomes Y)', () => {
    const q = rotateOrientation(IDENTITY, 'x', -1);
    close(sizeOf(orientedBox(zUpGroup(), q)), [0.4, 1.0, 0.6]);
    // the other direction would have put it on its head, but the size is the same: both are in the closed set of 24
    expect(ORIENTATIONS.some((o) => o.every((v, i) => Math.abs(v - (q[i] ?? 0)) < 1e-12))).toBe(true);
  });

  it('normalises to exactly W x H x D, centred on x/z, standing on y = 0, for all 24 orientations', () => {
    for (const q of ORIENTATIONS) {
      const dims = { widthCm: 80, depthCm: 50, heightCm: 180 };
      const { group } = buildNormalized(zUpGroup(), q, dims);
      const box = new Box3().setFromObject(group, true);
      close(box.getSize(new Vector3()).toArray(), [0.8, 1.8, 0.5], 1e-4);
      close([box.min.x + box.max.x, box.min.y, box.min.z + box.max.z], [0, 0, 0], 1e-4);
    }
  });

  it('keeps working when the root already sits inside a scaled wrapper and has its own transform', () => {
    const root = zUpGroup();
    root.position.set(1, 2, 3);
    root.scale.set(2, 2, 2);
    const first = buildNormalized(root, IDENTITY, { widthCm: 100, depthCm: 100, heightCm: 100 });
    const again = buildNormalized(root, rotateOrientation(IDENTITY, 'x', -1), {
      widthCm: 40,
      depthCm: 60,
      heightCm: 100,
    });
    expect(first.group).not.toBe(again.group);
    const box = new Box3().setFromObject(again.group, true);
    close(box.getSize(new Vector3()).toArray(), [0.4, 1, 0.6], 1e-4);
  });

  it('a flat model (no thickness) keeps finite scales and stays flat', () => {
    const root = new Group();
    const plane = new Mesh(new BoxGeometry(2, 0, 1.4), new MeshStandardMaterial());
    root.add(plane);
    root.updateMatrixWorld(true);
    const { group } = buildNormalized(root, IDENTITY, { widthCm: 200, depthCm: 140, heightCm: 1 });
    expect(group.scale.toArray().every(Number.isFinite)).toBe(true);
    const box = new Box3().setFromObject(group, true);
    close(box.getSize(new Vector3()).toArray(), [2, 0, 1.4], 1e-4);
  });

  it('uses the bind pose of a skinned model, not the pose it was saved in', () => {
    const root = new Group();
    const lower = new Bone();
    const upper = new Bone();
    upper.position.set(0, 0.5, 0);
    lower.add(upper);
    root.add(lower);
    const geometry = new BoxGeometry(0.2, 1, 0.2, 1, 4, 1).translate(0, 0.5, 0);
    const count = geometry.getAttribute('position').count;
    const indices = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      indices[i * 4] = geometry.getAttribute('position').getY(i) < 0.5 ? 0 : 1;
      weights[i * 4] = 1;
    }
    geometry.setAttribute('skinIndex', new BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new BufferAttribute(weights, 4));
    const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
    root.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new Skeleton([lower, upper]));
    // saved mid-animation: the upper bone is bent 70 degrees
    upper.rotation.z = (70 * Math.PI) / 180;
    root.updateMatrixWorld(true);
    expect(sizeOf(orientedBox(root, IDENTITY))[1]).toBeLessThan(0.95);

    const prepared = prepareScene({ scene: root, scenes: [root] });
    close(sizeOf(orientedBox(prepared, IDENTITY)), [0.2, 1, 0.2]);
  });

  it('counts triangles of indexed and plain geometry', () => {
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())); // 12 indexed
    root.add(new Mesh(new BoxGeometry(1, 1, 1).toNonIndexed(), new MeshStandardMaterial())); // 12
    expect(countTriangles(root)).toBe(24);
  });
});

describe('prepareScene', () => {
  it('drops cameras and lights and rejects a scene with nothing to draw', async () => {
    const gltf = await loadGltf(bytesOf('y-up.glb'));
    const scene = prepareScene(gltf);
    let lights = 0;
    scene.traverse((o) => {
      if ((o as { isLight?: boolean }).isLight || (o as { isCamera?: boolean }).isCamera) lights++;
    });
    expect(lights).toBe(0);
    expect(() => prepareScene({ scene: new Group(), scenes: [] })).toThrow(GlbLoadError);
  });
});

describe('the generated GLB test set', () => {
  const measure = async (name: string, q: Quat = IDENTITY) => {
    const root = prepareScene(await loadGltf(bytesOf(name)));
    return orientedBox(root, q);
  };

  it('y-up: 0.8 x 1.8 x 0.54 m prefills 80 x 54 x 180 cm', async () => {
    const dims = prefillDims(await measure('y-up.glb'));
    expect([dims.widthCm, dims.depthCm, dims.heightCm, dims.implausible]).toEqual([80, 54, 180, false]);
  });

  it('z-up: lies on its side until "X -90", then is 40 wide, 60 deep, 100 high', async () => {
    const asIs = prefillDims(await measure('z-up.glb'));
    expect([asIs.widthCm, asIs.depthCm, asIs.heightCm]).toEqual([40, 100, 60]);
    const fixed = prefillDims(await measure('z-up.glb', rotateOrientation(IDENTITY, 'x', -1)));
    expect([fixed.widthCm, fixed.depthCm, fixed.heightCm]).toEqual([40, 60, 100]);
  });

  it('mm-scaled: 800 x 1800 x 500 m is implausible, the ratios are kept with the longest side 100 cm', async () => {
    const dims = prefillDims(await measure('mm-scaled.glb'));
    expect(dims.implausible).toBe(true);
    expect(dims.heightCm).toBe(100);
    expect(dims.widthCm).toBeCloseTo((800 / 1800) * 100, 1);
  });

  it('flat rug: finite normalisation with a 1 cm minimum height', async () => {
    const dims = prefillDims(await measure('flat-rug.glb'));
    expect([dims.widthCm, dims.depthCm, dims.heightCm]).toEqual([200, 140, 1]);
    const template = await buildTemplate(bytesOf('flat-rug.glb'), IDENTITY);
    for (const part of template.parts) {
      const position = part.geometry.getAttribute('position');
      for (let i = 0; i < position.count * 3; i++) expect(Number.isFinite(position.array[i])).toBe(true);
    }
  });

  it('skinned: 0.2 x 1 x 0.2 m in the bind pose, although the file stores a bent pose', async () => {
    close(sizeOf(await measure('skinned.glb')), [0.2, 1, 0.2], 1e-4);
  });

  it('meshopt loads with the local decoder and keeps its size', async () => {
    const size = sizeOf(await measure('meshopt.glb'));
    close(size, [0.8, 1.8, 0.54], 2e-2);
  });

  it('merges every mesh of a model per material (12 meshes, 3 materials -> 3 draw calls) without losing triangles', async () => {
    const root = prepareScene(await loadGltf(bytesOf('multi-mesh.glb')));
    expect(countTriangles(root)).toBe(12 * 12);
    const template = await buildTemplate(bytesOf('multi-mesh.glb'), IDENTITY);
    expect(template.parts).toHaveLength(3);
    expect(template.triangleCount).toBe(12 * 12);
    expect(new Set(template.parts.map((p) => p.material)).size).toBe(3);
  });

  it('bakes into the unit box: 1 m wide and deep, 1 m high, centred and standing on the floor', async () => {
    const template = await buildTemplate(bytesOf('y-up.glb'), IDENTITY);
    const box = new Box3();
    for (const part of template.parts) box.union(part.geometry.boundingBox as Box3);
    close(box.min.toArray(), [-0.5, 0, -0.5], 1e-4);
    close(box.max.toArray(), [0.5, 1, 0.5], 1e-4);
    expect(UNIT_DIMS).toEqual({ widthCm: 100, depthCm: 100, heightCm: 100 });
  });

  it('a mirrored node keeps outward faces (winding flips with a negative determinant)', () => {
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    mesh.scale.set(-1, 1, 1);
    root.add(mesh);
    const template = bakeTemplate(root);
    const part = template.parts[0];
    const position = part?.geometry.getAttribute('position');
    const index = part?.geometry.index;
    if (!position || !index) throw new Error('no geometry');
    // every triangle's face normal must point away from the box centre
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, index.getX(i + k)));
      const normal = new Vector3()
        .subVectors(b as Vector3, a as Vector3)
        .cross(new Vector3().subVectors(c as Vector3, a as Vector3));
      expect(normal.dot(a as Vector3)).toBeGreaterThan(0);
    }
    expect(new Matrix4().identity().determinant()).toBe(1);
  });
});

describe('rejections', () => {
  it('a truncated GLB is corrupt', async () => {
    await expect(loadGltf(bytesOf('corrupt.glb'))).rejects.toMatchObject({ name: 'GlbLoadError', reason: 'corrupt' });
  });

  it('text that is not glTF is corrupt', async () => {
    await expect(loadGltf(new TextEncoder().encode('hello').buffer as ArrayBuffer)).rejects.toMatchObject({
      reason: 'corrupt',
    });
  });

  it('a .gltf with an external buffer asks for a GLB', async () => {
    await expect(loadGltf(bytesOf('external-refs.gltf'))).rejects.toMatchObject({
      reason: 'external-refs',
      message: 'This .gltf references external files. Export as .glb instead.',
    });
  });

  it('KTX2 textures are rejected by name', async () => {
    await expect(loadGltf(bytesOf('ktx2.glb'))).rejects.toMatchObject({ reason: 'unsupported-extension' });
    await expect(loadGltf(bytesOf('ktx2.glb'))).rejects.toThrow(/KTX2/);
  });

  it('a file over 50 MB is refused before parsing', async () => {
    await expect(loadGltf(new ArrayBuffer(51 * 1024 ** 2))).rejects.toMatchObject({ reason: 'too-large' });
  });
});
