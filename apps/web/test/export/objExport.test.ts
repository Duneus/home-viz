import { computeWallGeometry, type Placement } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Texture,
  Vector3,
} from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { describe, expect, it } from 'vitest';
import { fitFloor, type ObjSceneInput } from '../../src/export/obj/buildExportScene';
import { disposeExpanded, expandInstance, expandInstances } from '../../src/export/obj/expandInstances';
import { MaterialRegistry, type TextureFile } from '../../src/export/obj/materials';
import { exportModelToStrings, type ModelMeta } from '../../src/export/obj/modelExport';
import { sanitizeName, UniqueNames } from '../../src/export/obj/names';
import { writeObj } from '../../src/export/obj/objWriter';
import { sceneBounds } from '../../src/view3d/cameraPresets';
import { bakeTemplate } from '../../src/view3d/models/template';

const meta: ModelMeta = {
  appName: 'Home Viz Maker',
  projectName: 'My flat',
  layoutName: 'Option A',
  date: new Date('2026-12-13T10:00:00Z'),
  baseName: 'my-flat',
};

const bounds = (object: Object3D): Box3 => new Box3().setFromObject(object);
const near = (v: Vector3, x: number, y: number, z: number, eps = 1e-6) => {
  expect(v.x).toBeCloseTo(x, -Math.log10(eps));
  expect(v.y).toBeCloseTo(y, -Math.log10(eps));
  expect(v.z).toBeCloseTo(z, -Math.log10(eps));
};

describe('sanitizeName / UniqueNames', () => {
  it('keeps only ASCII letters, digits and underscores', () => {
    expect(sanitizeName('Sofa')).toBe('Sofa');
    expect(sanitizeName('Corner sofa (grey) #2')).toBe('Corner_sofa_grey_2');
    expect(sanitizeName('  Łóżko — duże  ')).toBe('Lozko_duze');
    expect(sanitizeName('日本')).toBe('Item');
    expect(sanitizeName('', 'Material')).toBe('Material');
    expect(sanitizeName('a\r\nb\to c')).toBe('a_b_o_c');
    expect(sanitizeName('___')).toBe('Item');
  });

  it('makes repeats unique, ignoring case', () => {
    const names = new UniqueNames();
    expect(names.claim('Sofa_3')).toBe('Sofa_3');
    expect(names.claim('Sofa_3')).toBe('Sofa_3_2');
    expect(names.claim('sofa_3')).toBe('sofa_3_3');
    expect(names.claim('Sofa_3_2')).toBe('Sofa_3_2_2');
  });
});

describe('instance expansion', () => {
  const unit = new BoxGeometry(1, 1, 1);
  const instances = (matrices: Matrix4[], colors?: Color[]) => {
    const mesh = new InstancedMesh(unit, new MeshStandardMaterial({ color: '#ffffff' }), matrices.length);
    for (const [i, m] of matrices.entries()) mesh.setMatrixAt(i, m);
    if (colors) {
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(colors.length * 3), 3);
      for (const [i, c] of colors.entries()) mesh.setColorAt(i, c);
    }
    return mesh;
  };
  const place = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) =>
    new Matrix4().compose(
      new Vector3(x, y, z),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ry),
      new Vector3(sx, sy, sz),
    );

  it('turns N instances into N meshes whose geometry sits at the instance', () => {
    const source = instances([place(0, 0.5, 0), place(3, 1, -2, 2, 2, 2), place(-4, 0.25, 1, 1, 0.5, 4, Math.PI / 2)]);
    const meshes = expandInstances(source);
    expect(meshes).toHaveLength(3);
    const [a, b, c] = meshes.map(bounds) as [Box3, Box3, Box3];
    near(a.min, -0.5, 0, -0.5);
    near(a.max, 0.5, 1, 0.5);
    near(b.min, 2, 0, -3);
    near(b.max, 4, 2, -1);
    // 1 x 0.5 x 4 box turned 90 degrees about Y: 4 wide in x, 1 deep in z
    near(c.min, -6, 0, 0.5);
    near(c.max, -2, 0.5, 1.5);
    for (const m of meshes) disposeExpanded(m);
  });

  it('applies the mesh world matrix on top of the instance matrix', () => {
    const source = instances([place(1, 0, 0)]);
    const parent = new Group();
    parent.position.set(0, 10, 0);
    parent.add(source);
    parent.updateMatrixWorld(true);
    near(bounds(expandInstance(source, 0)).min, 0.5, 9.5, -0.5);
  });

  it('leaves the source untouched and gives every instance its own geometry', () => {
    const source = instances([place(0, 0, 0), place(5, 0, 0)]);
    const before = Array.from(source.instanceMatrix.array);
    const verticesBefore = Array.from(unit.getAttribute('position').array);
    const [a, b] = expandInstances(source) as [Mesh, Mesh];
    expect(a.geometry).not.toBe(source.geometry);
    expect(a.geometry).not.toBe(b.geometry);
    expect(Array.from(source.instanceMatrix.array)).toEqual(before);
    expect(Array.from(unit.getAttribute('position').array)).toEqual(verticesBefore);
    let disposed = 0;
    a.geometry.addEventListener('dispose', () => disposed++);
    unit.addEventListener('dispose', () => disposed--);
    disposeExpanded(a);
    expect(disposed).toBe(1);
  });

  it('bakes instance colours into a tinted copy of the material and frees only that copy', () => {
    const base = new MeshStandardMaterial({ color: '#ffffff' });
    const source = new InstancedMesh(unit, base, 2);
    source.setMatrixAt(0, new Matrix4());
    source.setMatrixAt(1, new Matrix4());
    source.setColorAt(0, new Color(0.2, 0.4, 0.6));
    source.setColorAt(1, new Color(1, 0, 0));
    const [a, b] = expandInstances(source) as [Mesh, Mesh];
    const tint = (m: Mesh) => (m.material as MeshStandardMaterial).color;
    expect([tint(a).r, tint(a).g, tint(a).b].map((v) => +v.toFixed(4))).toEqual([0.2, 0.4, 0.6]);
    expect(tint(b).r).toBe(1);
    expect(a.material).not.toBe(base);
    expect(base.color.getHex()).toBe(0xffffff);
    let freed = 0;
    base.addEventListener('dispose', () => freed++);
    (a.material as MeshStandardMaterial).addEventListener('dispose', () => (freed += 10));
    disposeExpanded(a);
    expect(freed).toBe(10);
  });

  it('keeps front faces outside under a mirroring matrix', () => {
    const source = instances([new Matrix4().makeScale(-1, 1, 1)]);
    const geometry = expandInstance(source, 0).geometry;
    const p = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const at = (i: number) => new Vector3().fromBufferAttribute(p, index ? index.getX(i) : i);
    let outward = 0;
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      if (normal.dot(a.clone().add(b).add(c).divideScalar(3)) > 0) outward++;
    }
    expect(outward).toBe((index?.count ?? p.count) / 3);
  });
});

describe('MaterialRegistry / MTL', () => {
  const standard = (over: ConstructorParameters<typeof MeshStandardMaterial>[0]) => new MeshStandardMaterial(over);

  it('writes linear Kd, opacity, Ns and illum with unique sanitised names', () => {
    const registry = new MaterialRegistry();
    const grey = standard({ color: '#808080', roughness: 0.82, metalness: 0.02 });
    expect(registry.nameOf(grey)).toBe('Color_808080');
    expect(registry.nameOf(grey)).toBe('Color_808080'); // the same look is one entry
    const glass = standard({
      name: 'Glass pane (blue)',
      color: '#3366cc',
      transparent: true,
      opacity: 0.4,
      roughness: 0.1,
    });
    expect(registry.nameOf(glass)).toBe('Glass_pane_blue');
    const another = standard({ name: 'glass pane blue', color: '#ff0000' });
    expect(registry.nameOf(another)).toBe('glass_pane_blue_2');
    expect(registry.count).toBe(3);

    const mtl = registry.mtl(['Home Viz Maker', 'Units: metres']);
    expect(mtl.startsWith('# Home Viz Maker\n# Units: metres\n')).toBe(true);
    const block = (name: string) => mtl.split('\n\n').find((b) => b.includes(`newmtl ${name}\n`)) ?? '';
    // #808080 is 0.2159 in linear light: Blender reads Kd as scene-linear
    expect(block('Color_808080')).toContain('Kd 0.215861 0.215861 0.215861');
    expect(block('Color_808080')).toContain('d 1\n');
    expect(block('Color_808080')).toContain('illum 2');
    expect(block('Glass_pane_blue')).toContain('d 0.4');
    expect(block('Glass_pane_blue')).toContain('Ns 810\n'); // (1 - roughness)^2 * 1000, Blender's pair
    expect(mtl).not.toMatch(/Ns NaN|undefined/);
    for (const name of ['Color_808080', 'Glass_pane_blue', 'glass_pane_blue_2']) {
      expect(mtl).toContain(`newmtl ${name}\n`);
    }
  });

  it('refers to a texture file only when one was given', () => {
    const texture = new Texture();
    const file: TextureFile = { fileName: 'plan.png', data: new Uint8Array([1]) };
    const registry = new MaterialRegistry(new Map([[texture, file]]));
    const floor = standard({ name: 'Floor', map: texture });
    const unknown = standard({ name: 'Rug', color: '#aa5533', map: new Texture() });
    expect(registry.nameOf(floor)).toBe('Floor');
    expect(registry.nameOf(unknown)).toBe('Rug');
    const mtl = registry.mtl([]);
    expect(mtl).toContain('map_Kd plan.png');
    expect(mtl.match(/map_Kd/g)).toHaveLength(1);
    expect(mtl.split('newmtl Floor')[1]?.split('newmtl')[0]).toContain('Kd 1 1 1');
    expect(registry.usedTextureFiles()).toEqual([file]);
  });
});

/** A ready model: a 1 x 1 x 1 template of two meshes with two materials. */
function modelTemplate() {
  const root = new Group();
  const wood = new MeshStandardMaterial({ name: 'Wood', color: '#8b5a2b' });
  const cloth = new MeshStandardMaterial({ name: 'Cloth', color: '#4466aa' });
  const a = new Mesh(new BoxGeometry(1, 0.5, 1), wood);
  a.position.set(0, 0.25, 0);
  const b = new Mesh(new BoxGeometry(1, 0.5, 0.2), cloth);
  b.position.set(0, 0.75, -0.4);
  root.add(a, b);
  return bakeTemplate(root);
}

/** The apartment with `n` items; the last `modelCount` of them become placements of model assets 00, 01, 02... */
function inputOf(n: number, modelCount = 0, readyModels = true, source = fixtureDoc.furnished(n)): ObjSceneInput {
  const doc = source;
  const layoutId = Object.keys(doc.layouts)[0] as string;
  const placements = Object.values(doc.placements)
    .filter((p) => p.layoutId === layoutId)
    .sort((x, y) => x.sortIndex - y.sortIndex);
  for (const [i, p] of placements.slice(placements.length - modelCount).entries()) {
    Object.assign(p, { kind: 'model', catalogType: null, modelAssetId: `model-asset-${String(i).padStart(2, '0')}` });
  }
  const geometry = computeWallGeometry(doc.walls, doc.openings);
  const template = modelTemplate();
  const templates = new Map(
    readyModels
      ? Array.from(
          { length: Math.max(1, modelCount) },
          (_, i) => [`model-asset-${String(i).padStart(2, '0')}`, template] as const,
        ).slice(0, 1)
      : [],
  );
  return {
    placements,
    geometry,
    walls: doc.walls,
    templates,
    floor: fitFloor(sceneBounds(geometry, doc.walls, placements), doc.settings.floorColor, null),
  };
}

/** The `o` names, in order. */
const objectNames = (obj: string): string[] => [...obj.matchAll(/^o (.+)$/gm)].map((m) => m[1] as string);

describe('OBJ export of a document', () => {
  it('writes Walls, Floor and one uniquely named object per item, with a header and mtllib', () => {
    const input = inputOf(25);
    const { obj, mtl, stats } = exportModelToStrings(input, meta);
    const lines = obj.split('\n');
    expect(lines.slice(0, 6)).toEqual([
      '# Home Viz Maker - 3D model export',
      '# Project: My flat',
      '# Layout: Option A',
      '# Units: metres, Y-up',
      '# Date: 2026-12-13T10:00:00.000Z',
      'mtllib my-flat.mtl',
    ]);
    const names = objectNames(obj);
    expect(names.slice(0, 2)).toEqual(['Walls', 'Floor']);
    expect(names).toHaveLength(2 + 25);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(names.every((n) => /^[A-Za-z0-9_]+$/.test(n))).toBe(true);
    expect(names[2]).toMatch(/^[A-Za-z]+(_[A-Za-z]+)*_1$/);
    expect(stats.items).toBe(25);
    // every usemtl is defined in the mtl
    const defined = new Set([...mtl.matchAll(/^newmtl (.+)$/gm)].map((m) => m[1]));
    const used = new Set([...obj.matchAll(/^usemtl (.+)$/gm)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(3);
    for (const name of used) expect(defined.has(name)).toBe(true);
    expect(used.has('Walls_Side') && used.has('Walls_Top') && used.has('Floor')).toBe(true);
    expect(obj).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('round-trips through OBJLoader: same objects, same bounding box within 1 mm', () => {
    const input = inputOf(30, 3);
    const { obj } = exportModelToStrings(input, meta);
    const parsed = new OBJLoader().parse(obj);
    expect(parsed.children.map((c) => c.name)).toEqual(objectNames(obj));
    expect(parsed.children).toHaveLength(2 + 30);

    // the source: the apartment's walls, floor and every placement's footprint and height
    const expected = new Box3();
    const { min, max } = sceneBounds(input.geometry, input.walls, input.placements);
    expected.min.set(...min);
    expected.max.set(...max);
    const actual = bounds(parsed);
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(actual.min[axis]).toBeCloseTo(expected.min[axis], 3);
      expect(actual.max[axis]).toBeCloseTo(expected.max[axis], 3);
    }
    // footprints are OBBs, so their corners lie inside the scene box; the box is reached by something
    expect(actual.max.y).toBeCloseTo(
      Math.max(...input.placements.map((p) => (p.elevationCm + p.heightCm) / 100), 2.6),
      3,
    );
  });

  it('puts each item at its own position, size and rotation', () => {
    const input = inputOf(30, 3);
    const { obj } = exportModelToStrings(input, meta);
    const parsed = new OBJLoader().parse(obj);
    const byName = new Map(parsed.children.map((c) => [c.name, c]));
    const numbered = [...input.placements].sort((a, b) => a.sortIndex - b.sortIndex);
    for (const [i, p] of numbered.entries()) {
      const object = [...byName.values()].find((c) => c.name.endsWith(`_${i + 1}`) && c.name !== 'Walls');
      expect(object, `object for item ${i + 1}`).toBeDefined();
      const box = bounds(object as Object3D);
      const centre = box.getCenter(new Vector3());
      const quarter = Math.round(p.rotationDeg / 90) % 2 === 1;
      const [w, d] = quarter ? [p.depthCm, p.widthCm] : [p.widthCm, p.depthCm];
      // item parts of catalog items lie inside the footprint; round items fill 100 %, so allow a footprint of w x d
      expect(box.max.x - box.min.x).toBeLessThanOrEqual(w / 100 + 1e-3);
      expect(box.max.z - box.min.z).toBeLessThanOrEqual(d / 100 + 1e-3);
      expect(box.max.y).toBeLessThanOrEqual((p.elevationCm + p.heightCm) / 100 + 1e-3);
      expect(Math.abs(centre.x - p.xCm / 100)).toBeLessThan(w / 200 + 1e-3);
      expect(Math.abs(centre.z - p.yCm / 100)).toBeLessThan(d / 200 + 1e-3);
    }
  });

  it('exports a model placement from its template, and a model without one as a box of its size', () => {
    const ready = inputOf(30, 3, true);
    const missing = inputOf(30, 3, false);
    const a = exportModelToStrings(ready, meta);
    const b = exportModelToStrings(missing, meta);
    expect(a.stats.placeholders).toBe(2); // 3 model placements, assets 00, 01, 02: only 00 is ready
    expect(b.stats.placeholders).toBe(3);
    expect(a.mtl).toContain('newmtl Wood');
    expect(a.mtl).toContain('newmtl Cloth');
    const model = ready.placements.find((p) => p.modelAssetId === 'model-asset-00') as Placement;
    const parsed = new OBJLoader().parse(a.obj);
    const object = parsed.children.find((c) => c.name.endsWith(`_${model.sortIndex + 1}`)) as Object3D;
    const box = bounds(object);
    const quarter = Math.round(model.rotationDeg / 90) % 2 === 1;
    const [w, d] = quarter ? [model.depthCm, model.widthCm] : [model.widthCm, model.depthCm];
    expect(box.max.x - box.min.x).toBeCloseTo(w / 100, 3);
    expect(box.max.z - box.min.z).toBeCloseTo(d / 100, 3);
    expect(box.max.y - box.min.y).toBeCloseTo(model.heightCm / 100, 3);
  });

  it('has holes for openings: the wall mesh has more triangles than the walls without openings', () => {
    const withOpenings = inputOf(0);
    const without = { ...withOpenings, geometry: computeWallGeometry(withOpenings.walls, {}) };
    const trianglesOf = (input: ObjSceneInput) => {
      const parsed = new OBJLoader().parse(exportModelToStrings(input, meta).obj);
      const walls = parsed.getObjectByName('Walls') as Group;
      let n = 0;
      walls.traverse((o) => {
        const g = (o as Mesh).geometry;
        if (g) n += g.getAttribute('position').count / 3;
      });
      return n;
    };
    expect(trianglesOf(withOpenings)).toBeGreaterThan(trianglesOf(without));
  });

  it('scales: 200 items and 20 models', () => {
    const doc = fixtureDoc.n01();
    const input = inputOf(200, 0, true, doc);
    input.templates = new Map(
      input.placements.flatMap((p) => (p.modelAssetId ? [[p.modelAssetId, modelTemplate()] as const] : [])),
    );
    const started = performance.now();
    const { obj, stats } = exportModelToStrings(input, meta);
    const ms = performance.now() - started;
    expect(stats.items).toBe(200);
    expect(objectNames(obj)).toHaveLength(202);
    expect(ms).toBeLessThan(5000);
  });

  it('is cut to the plan picture when the floor shows it', () => {
    const texture = new Texture();
    const floor = fitFloor({ min: [1, 0, 1], max: [10, 3, 7] }, '#cccccc', { texture, widthM: 8, depthM: 20 });
    expect(floor.rect).toEqual({ x0: 1, z0: 1, x1: 8, z1: 7 });
    expect(
      fitFloor({ min: [9, 0, 1], max: [10, 3, 7] }, '#cccccc', { texture, widthM: 8, depthM: 20 }).plan,
    ).toBeNull();
    const files = new Map([[texture, { fileName: 'plan.png', data: new Uint8Array([1]) }]]);
    const input = { ...inputOf(0), floor };
    const { obj, mtl, textures } = exportModelToStrings(input, meta, files);
    expect(mtl).toContain('map_Kd plan.png');
    expect(textures).toHaveLength(1);
    const floorBlock = obj.slice(obj.indexOf('o Floor'));
    const uvs = [...floorBlock.matchAll(/^vt (\S+) (\S+)$/gm)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(uvs).toEqual([
      [1 / 8, 0.95],
      [1 / 8, 0.65],
      [1, 0.65],
      [1, 0.95],
    ]);
  });
});

describe('writeObj', () => {
  it('applies mesh world matrices and keeps face indices running across meshes', () => {
    const registry = new MaterialRegistry();
    const a = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#ff0000' }));
    a.position.set(10, 0, 0);
    const b = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ color: '#00ff00' }));
    const group = new Group();
    group.name = 'Pair';
    group.add(a, b);
    const text = [...writeObj([], 'x.mtl', [group], registry)].join('');
    expect(text).toContain('o Pair');
    expect(text).toContain('v 10.5 0.5 0.5');
    const faces = text.split('\n').filter((l) => l.startsWith('f '));
    expect(faces).toHaveLength(24);
    // the second box refers to vertices 25..48
    expect(
      Math.min(
        ...faces.slice(12).flatMap((f) =>
          f
            .slice(2)
            .split(' ')
            .map((t) => Number(t.split('/')[0])),
        ),
      ),
    ).toBe(25);
    const parsed = new OBJLoader().parse(text);
    expect(parsed.children).toHaveLength(1);
    const box = bounds(parsed);
    near(box.min, -1, -1, -1, 1e-4);
    near(box.max, 10.5, 1, 1, 1e-4);
  });
});
