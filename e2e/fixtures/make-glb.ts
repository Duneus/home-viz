// Generates the GLB test set (A§9.7) into e2e/fixtures/files/glb/. The output is committed; re-run after editing:
//   pnpm --filter @hvm/e2e exec tsx fixtures/make-glb.ts
// Every model is tiny (a few boxes), so the whole set stays far below 1 MB.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, type Buffer as GltfBuffer, type Material, type Node, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco, meshopt } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptEncoder } from 'meshoptimizer';

export const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'files', 'glb');

type V3 = [number, number, number];

interface BoxSpec {
  center: V3;
  size: V3;
}

/** 24-vertex box (flat normals) as a mesh primitive on `node`. */
function addBox(doc: Document, buffer: GltfBuffer, parent: Node | null, spec: BoxSpec, material: Material): Node {
  const [cx, cy, cz] = spec.center;
  const [hx, hy, hz] = spec.size.map((s) => s / 2) as V3;
  const faces: { n: V3; u: V3; v: V3 }[] = [
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const f of faces) {
    const base = positions.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      positions.push(
        cx + (f.n[0] + f.u[0] * a + f.v[0] * b) * hx,
        cy + (f.n[1] + f.u[1] * a + f.v[1] * b) * hy,
        cz + (f.n[2] + f.u[2] * a + f.v[2] * b) * hz,
      );
      normals.push(...f.n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const prim = doc
    .createPrimitive()
    .setMaterial(material)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(indices)).setBuffer(buffer))
    .setAttribute(
      'POSITION',
      doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer),
    )
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buffer));
  const node = doc.createNode().setMesh(doc.createMesh().addPrimitive(prim));
  parent?.addChild(node);
  return node;
}

function newDoc() {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  return { doc, buffer, scene };
}

const material = (doc: Document, name: string, rgb: V3) =>
  doc
    .createMaterial(name)
    .setBaseColorFactor([...rgb, 1])
    .setRoughnessFactor(0.8)
    .setMetallicFactor(0);

/** A wardrobe-like cabinet, Y-up, front (+Z) marked by a handle block: 0.8 wide, 1.8 high, 0.5 deep. */
function yUp(scale = 1) {
  const { doc, buffer, scene } = newDoc();
  const wood = material(doc, 'wood', [0.62, 0.45, 0.28]);
  const dark = material(doc, 'handle', [0.2, 0.2, 0.22]);
  const root = doc.createNode('wardrobe').setScale([scale, scale, scale]);
  scene.addChild(root);
  addBox(doc, buffer, root, { center: [0, 0.9, 0], size: [0.8, 1.8, 0.5] }, wood);
  addBox(doc, buffer, root, { center: [0, 1.0, 0.27], size: [0.06, 0.4, 0.04] }, dark);
  return doc;
}

/**
 * The same kind of piece modelled the Blender way: Z up, front towards -Y. 0.4 wide (X), 0.6 deep (Y), 1.0 high (Z):
 * a chair with a seat, a backrest at the back (+Y) and four legs. Imported as is it lies on its back; pressing
 * "X -90" turns +Z into +Y and -Y into +Z, which stands it up facing front.
 */
function zUp() {
  const { doc, buffer, scene } = newDoc();
  const wood = material(doc, 'wood', [0.62, 0.45, 0.28]);
  const cushion = material(doc, 'cushion', [0.25, 0.4, 0.6]);
  const root = doc.createNode('chair');
  scene.addChild(root);
  addBox(doc, buffer, root, { center: [0, 0, 0.5], size: [0.4, 0.6, 0.06] }, cushion); // seat at z = 0.5
  addBox(doc, buffer, root, { center: [0, 0.27, 0.75], size: [0.4, 0.06, 0.5] }, wood); // backrest (+Y = back)
  for (const [x, y] of [
    [-0.17, -0.27],
    [0.17, -0.27],
    [-0.17, 0.27],
    [0.17, 0.27],
  ] as const) {
    addBox(doc, buffer, root, { center: [x, y, 0.235], size: [0.06, 0.06, 0.47] }, wood);
  }
  return doc;
}

/** Twelve meshes over three materials: a table with a top, a shelf, four legs and six drawer fronts. */
function multiMesh() {
  const { doc, buffer, scene } = newDoc();
  const wood = material(doc, 'wood', [0.62, 0.45, 0.28]);
  const metal = material(doc, 'metal', [0.55, 0.57, 0.6]);
  const paint = material(doc, 'paint', [0.85, 0.82, 0.74]);
  const root = doc.createNode('desk');
  scene.addChild(root);
  addBox(doc, buffer, root, { center: [0, 0.74, 0], size: [1.4, 0.04, 0.7] }, wood);
  addBox(doc, buffer, root, { center: [0, 0.3, 0], size: [1.3, 0.03, 0.6] }, paint);
  for (const [x, z] of [
    [-0.65, -0.3],
    [0.65, -0.3],
    [-0.65, 0.3],
    [0.65, 0.3],
  ] as const) {
    addBox(doc, buffer, root, { center: [x, 0.36, z], size: [0.05, 0.72, 0.05] }, metal);
  }
  for (let i = 0; i < 6; i++) {
    addBox(doc, buffer, root, { center: [-0.45 + 0.18 * i, 0.55, 0.31], size: [0.16, 0.14, 0.02] }, paint);
  }
  return doc;
}

/**
 * One of the distinct multi-mesh pieces of the N-01 scenario: a cabinet body, four legs and `12 + variant % 12`
 * drawer fronts over three materials (15 to 26 meshes), each variant a different size so no two files are equal.
 */
function perfModel(variant: number) {
  const { doc, buffer, scene } = newDoc();
  const wood = material(doc, 'wood', [0.62 - 0.01 * (variant % 7), 0.45, 0.28]);
  const metal = material(doc, 'metal', [0.55, 0.57, 0.6]);
  const paint = material(doc, 'paint', [0.85, 0.82 - 0.01 * (variant % 5), 0.74]);
  const width = 1 + 0.04 * variant;
  const root = doc.createNode(`piece-${variant}`);
  scene.addChild(root);
  addBox(doc, buffer, root, { center: [0, 0.5, 0], size: [width, 0.7, 0.5] }, wood);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    addBox(doc, buffer, root, { center: [sx * (width / 2 - 0.04), 0.075, sz * 0.2], size: [0.05, 0.15, 0.05] }, metal);
  }
  const fronts = 12 + (variant % 12);
  for (let i = 0; i < fronts; i++) {
    const x = -width / 2 + ((i + 0.5) * width) / fronts;
    addBox(doc, buffer, root, { center: [x, 0.5, 0.26], size: [width / fronts - 0.01, 0.6, 0.02] }, paint);
  }
  return doc;
}

/** Bytes of `count` distinct multi-mesh GLBs (N-01 perf scenario); the dimensions are 1 + 0.04 x variant by 0.85 by 0.54 m. */
export async function buildPerfModels(count: number): Promise<{ glb: Uint8Array; widthM: number }[]> {
  const out: { glb: Uint8Array; widthM: number }[] = [];
  for (let i = 0; i < count; i++) out.push({ glb: await toGlb(perfModel(i)), widthM: 1 + 0.04 * i });
  return out;
}

/** A flat rug: a 2 x 1.4 m plane with no thickness. */
function flatRug() {
  const { doc, buffer, scene } = newDoc();
  const prim = doc
    .createPrimitive()
    .setMaterial(material(doc, 'wool', [0.7, 0.25, 0.25]))
    .setIndices(
      doc
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint16Array([0, 2, 1, 0, 3, 2]))
        .setBuffer(buffer),
    )
    .setAttribute(
      'POSITION',
      doc
        .createAccessor()
        .setType('VEC3')
        .setArray(new Float32Array([-1, 0, -0.7, 1, 0, -0.7, 1, 0, 0.7, -1, 0, 0.7]))
        .setBuffer(buffer),
    )
    .setAttribute(
      'NORMAL',
      doc
        .createAccessor()
        .setType('VEC3')
        .setArray(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]))
        .setBuffer(buffer),
    );
  scene.addChild(doc.createNode('rug').setMesh(doc.createMesh().addPrimitive(prim)));
  return doc;
}

/**
 * A two-bone column (0.2 x 1 x 0.2 m in the bind pose). The upper joint node is exported rotated 70 degrees about Z,
 * as if saved mid-animation: measured and drawn in the bind pose it must stay 1 m tall and straight.
 */
function skinned() {
  const { doc, buffer, scene } = newDoc();
  const skinMaterial = material(doc, 'skin', [0.4, 0.62, 0.45]);
  const lower = doc.createNode('lower').setTranslation([0, 0, 0]);
  const upper = doc
    .createNode('upper')
    .setTranslation([0, 0.5, 0])
    .setRotation([0, 0, Math.sin((70 * Math.PI) / 360), Math.cos((70 * Math.PI) / 360)]);
  lower.addChild(upper);

  const positions: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const rings = 5; // y = 0, 0.25, 0.5, 0.75, 1
  for (let r = 0; r < rings; r++) {
    const y = r / (rings - 1);
    for (const [x, z] of [
      [-0.1, -0.1],
      [0.1, -0.1],
      [0.1, 0.1],
      [-0.1, 0.1],
    ] as const) {
      positions.push(x, y, z);
      joints.push(y < 0.5 ? 0 : 1, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let k = 0; k < 4; k++) {
      const a = r * 4 + k;
      const b = r * 4 + ((k + 1) % 4);
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  indices.push(0, 2, 1, 0, 3, 2); // bottom cap
  const top = (rings - 1) * 4;
  indices.push(top, top + 1, top + 2, top, top + 2, top + 3);

  const prim = doc
    .createPrimitive()
    .setMaterial(skinMaterial)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(indices)).setBuffer(buffer))
    .setAttribute(
      'POSITION',
      doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer),
    )
    .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(new Uint8Array(joints)).setBuffer(buffer))
    .setAttribute(
      'WEIGHTS_0',
      doc.createAccessor().setType('VEC4').setArray(new Float32Array(weights)).setBuffer(buffer),
    );
  const inverseBind = new Float32Array([
    ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.5, 0, 1],
  ]);
  const skin = doc
    .createSkin('column')
    .addJoint(lower)
    .addJoint(upper)
    .setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(inverseBind).setBuffer(buffer));
  const meshNode = doc.createNode('column').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin);
  scene.addChild(lower);
  scene.addChild(meshNode);
  return doc;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function toGlb(doc: Document): Promise<Uint8Array> {
  return io.writeBinary(doc);
}

/** Replaces the JSON chunk of a GLB (keeping the binary chunk) after `edit` changed the parsed JSON. */
function patchJson(glb: Uint8Array, edit: (json: Record<string, unknown>) => void): Uint8Array {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as Record<string, unknown>;
  edit(json);
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4 !== 0) text += ' ';
  const jsonBytes = new TextEncoder().encode(text);
  const rest = glb.subarray(20 + jsonLength);
  const out = new Uint8Array(20 + jsonBytes.length + rest.length);
  const outView = new DataView(out.buffer);
  out.set(glb.subarray(0, 12));
  outView.setUint32(8, out.length, true);
  outView.setUint32(12, jsonBytes.length, true);
  outView.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.set(rest, 20 + jsonBytes.length);
  return out;
}

export async function buildAll(): Promise<Record<string, Uint8Array | string>> {
  const files: Record<string, Uint8Array | string> = {};
  files['y-up.glb'] = await toGlb(yUp());
  files['z-up.glb'] = await toGlb(zUp());
  files['mm-scaled.glb'] = await toGlb(yUp(1000)); // authored in millimetres: 800 x 1800 x 500 units
  files['multi-mesh.glb'] = await toGlb(multiMesh());
  files['skinned.glb'] = await toGlb(skinned());
  files['flat-rug.glb'] = await toGlb(flatRug());

  const compress = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.encoder': await draco3d.createEncoderModule(),
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'meshopt.encoder': MeshoptEncoder,
  });
  await MeshoptEncoder.ready;
  const dracoDoc = yUp();
  dracoDoc.createExtension(KHRDracoMeshCompression).setRequired(true);
  await dracoDoc.transform(draco({ method: 'edgebreaker' }));
  files['draco.glb'] = await compress.writeBinary(dracoDoc);
  const meshoptDoc = yUp();
  meshoptDoc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await meshoptDoc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  files['meshopt.glb'] = await compress.writeBinary(meshoptDoc);

  const plain = files['y-up.glb'] as Uint8Array;
  files['ktx2.glb'] = patchJson(plain, (json) => {
    json.extensionsUsed = ['KHR_texture_basisu'];
    json.extensionsRequired = ['KHR_texture_basisu'];
  });
  // A valid header and JSON chunk length that run past the end of the file.
  files['corrupt.glb'] = plain.slice(0, 64);
  files['external-refs.gltf'] = JSON.stringify({
    asset: { version: '2.0', generator: 'make-glb' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ uri: 'external-refs.bin', byteLength: 36 }],
  });
  return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const files = await buildAll();
  for (const [name, data] of Object.entries(files)) {
    fs.writeFileSync(path.join(OUT_DIR, name), data);
    console.log(`${name}: ${typeof data === 'string' ? data.length : data.length} bytes`);
  }
}
