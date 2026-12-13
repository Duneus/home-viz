import { CATALOG, computeWallGeometry, footprintCorners, type Placement } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { Color, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  boundsRadius,
  CAMERA_FOV_DEG,
  directionOf,
  type PresetKind,
  presetCamera,
  sceneBounds,
} from '../src/view3d/cameraPresets';
import { exportBaseSize, exportSize } from '../src/view3d/export3d';
import {
  composeItemBox,
  countModelBoxes,
  countPartInstances,
  fillModelBoxInstances,
  fillPartInstances,
  partColor,
  partsOf,
} from '../src/view3d/geometry/instances';

const box = (over: Partial<Placement> = {}): Placement => ({
  id: 'p',
  layoutId: 'l',
  lineageId: 'x',
  libraryItemId: null,
  name: 'Box',
  kind: 'box',
  catalogType: null,
  modelAssetId: null,
  widthCm: 100,
  depthCm: 60,
  heightCm: 80,
  elevationCm: 0,
  color: '#808080',
  collides: true,
  notes: '',
  xCm: 300,
  yCm: 500,
  rotationDeg: 0,
  lockProportions: false,
  locked: false,
  sortIndex: 0,
  ...over,
});

const at = (m: Matrix4, x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(m);

describe('instance matrices (A§2 mapping)', () => {
  it('puts the unit box at (x/100, elevation/100 + y, y/100) and scales it to W x H x D metres', () => {
    const p = box({ elevationCm: 50 });
    const m = composeItemBox(p, [0, p.heightCm / 2, 0], [p.widthCm, p.heightCm, p.depthCm]);
    const c = at(m, 0, 0, 0);
    expect(c.x).toBeCloseTo(3, 9);
    expect(c.y).toBeCloseTo(0.5 + 0.4, 9);
    expect(c.z).toBeCloseTo(5, 9);
    const far = at(m, 0.5, 0.5, 0.5);
    expect(far.x - c.x).toBeCloseTo(0.5, 9); // W / 2
    expect(far.y - c.y).toBeCloseTo(0.4, 9); // H / 2
    expect(far.z - c.z).toBeCloseTo(0.3, 9); // D / 2
  });

  it('keeps the front (+z) facing plan +y at rotation 0', () => {
    const p = box();
    const front = at(composeItemBox(p, [0, 10, 25], [10, 10, 10]), 0, 0, 0);
    expect(front.z).toBeGreaterThan(p.yCm / 100);
    expect(front.x).toBeCloseTo(p.xCm / 100, 9);
  });

  it('rotates clockwise on screen: 90 degrees turns the front from plan +y to plan -x', () => {
    const p = box({ rotationDeg: 90 });
    const front = at(composeItemBox(p, [0, 10, 25], [10, 10, 10]), 0, 0, 0);
    expect(front.x).toBeCloseTo(p.xCm / 100 - 0.25, 9);
    expect(front.z).toBeCloseTo(p.yCm / 100, 9);
  });

  it('matches footprintCorners for any pose (the 2D and 3D views cannot disagree)', () => {
    for (const rotationDeg of [0, 37, 90, 181, 270, 359]) {
      const p = box({ rotationDeg, widthCm: 140, depthCm: 55, xCm: 1234, yCm: -88 });
      const m = composeItemBox(p, [0, p.heightCm / 2, 0], [p.widthCm, p.heightCm, p.depthCm]);
      const corners = footprintCorners(p, p);
      const signs: [number, number][] = [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ];
      signs.forEach(([sx, sz], i) => {
        const w = at(m, sx, -0.5, sz);
        expect(w.x).toBeCloseTo((corners[i]?.x ?? Number.NaN) / 100, 9);
        expect(w.z).toBeCloseTo((corners[i]?.y ?? Number.NaN) / 100, 9);
        expect(w.y).toBeCloseTo(0, 9);
      });
    }
  });

  it('never leaves the item box: every part of every catalog type stays inside its W x D x H', () => {
    for (const entry of CATALOG) {
      const {
        widthCm: w,
        depthCm: d,
        heightCm: h,
      } = { widthCm: entry.defaults.widthCm, depthCm: entry.defaults.depthCm, heightCm: entry.defaults.heightCm };
      const p = box({
        kind: 'catalog',
        catalogType: entry.type,
        widthCm: w,
        depthCm: d,
        heightCm: h,
        rotationDeg: 33,
        elevationCm: 20,
      });
      const outline = footprintCorners(p, p);
      const xs = outline.map((c) => c.x / 100);
      const zs = outline.map((c) => c.y / 100);
      for (const part of partsOf(p)) {
        const m = composeItemBox(p, part.center, part.size);
        for (const sx of [-0.5, 0.5]) {
          for (const sy of [-0.5, 0.5]) {
            for (const sz of [-0.5, 0.5]) {
              const v = at(m, sx, sy, sz);
              expect(v.x).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-6);
              expect(v.x).toBeLessThanOrEqual(Math.max(...xs) + 1e-6);
              expect(v.z).toBeGreaterThanOrEqual(Math.min(...zs) - 1e-6);
              expect(v.z).toBeLessThanOrEqual(Math.max(...zs) + 1e-6);
              expect(v.y).toBeGreaterThanOrEqual((p.elevationCm - 1e-6) / 100);
              expect(v.y).toBeLessThanOrEqual((p.elevationCm + h) / 100 + 1e-6);
            }
          }
        }
      }
    }
  });
});

describe('instance buffers', () => {
  const doc = fixtureDoc.n01();
  const placements = Object.values(doc.placements);

  it('writes one instance per part, boxes and cylinders separately, plus one box per model placement', () => {
    const boxes = countPartInstances(placements, 'box');
    const cylinders = countPartInstances(placements, 'cylinder');
    const models = countModelBoxes(placements);
    expect(models).toBe(20);
    expect(boxes).toBeGreaterThan(200);
    expect(cylinders).toBeGreaterThan(0);
    const out = { matrices: new Float32Array(boxes * 16), colors: new Float32Array(boxes * 3) };
    expect(fillPartInstances(placements, 'box', new Set(), out)).toBe(boxes);
    expect(out.matrices.every(Number.isFinite)).toBe(true);
    const modelOut = { matrices: new Float32Array(models * 16), colors: new Float32Array(models * 3) };
    expect(fillModelBoxInstances(placements, new Set(), modelOut)).toBe(models);
  });

  it('draws a model placement as a W x D x H box standing on the floor', () => {
    const p = box({ kind: 'model', modelAssetId: 'a', widthCm: 80, depthCm: 40, heightCm: 120, rotationDeg: 0 });
    const out = { matrices: new Float32Array(16), colors: new Float32Array(3) };
    fillModelBoxInstances([p], new Set(), out);
    const m = new Matrix4().fromArray(out.matrices);
    expect(at(m, 0, -0.5, 0).y).toBeCloseTo(0, 6);
    expect(at(m, 0, 0.5, 0).y).toBeCloseTo(1.2, 6);
    expect(at(m, 0.5, 0, 0).x - at(m, -0.5, 0, 0).x).toBeCloseTo(0.8, 6);
  });

  it('multiplies the item colour by the part shade and tints warned items red', () => {
    const plain = partColor('#808080', 1, false, new Color());
    const dark = partColor('#808080', 0.5, false, new Color());
    const warned = partColor('#808080', 1, true, new Color());
    expect(dark.r).toBeCloseTo(plain.r * 0.5, 9);
    expect(warned.r).toBeGreaterThan(plain.r);
    expect(warned.g).toBeLessThan(plain.g);
    expect(warned.b).toBeLessThan(plain.b);
  });

  it('fills 200 items quickly enough to run on every pointer move', () => {
    const boxes = countPartInstances(placements, 'box');
    const out = { matrices: new Float32Array(boxes * 16), colors: new Float32Array(boxes * 3) };
    fillPartInstances(placements, 'box', new Set(), out); // warm the parts cache
    const runs: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now();
      fillPartInstances(placements, 'box', new Set(), out);
      runs.push(performance.now() - t0);
    }
    runs.sort((a, b) => a - b);
    expect(runs[4]).toBeLessThan(5);
  });
});

describe('camera presets (R-55)', () => {
  const doc = fixtureDoc.apartment();
  const geo = computeWallGeometry(doc.walls, doc.openings);
  const bounds = sceneBounds(geo, doc.walls, []);

  function cameraFor(kind: PresetKind, aspect: number): PerspectiveCamera {
    const c = presetCamera(kind, bounds, { fovDeg: CAMERA_FOV_DEG, aspect });
    const cam = new PerspectiveCamera(CAMERA_FOV_DEG, aspect, 0.05, 500);
    cam.position.set(...c.position);
    cam.lookAt(...c.target);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    return cam;
  }

  it('frames the whole plan for every preset and aspect ratio', () => {
    for (const kind of ['top', 'iso', 'fit'] as const) {
      for (const aspect of [0.7, 1.6, 2.4]) {
        const cam = cameraFor(kind, aspect);
        for (const x of [bounds.min[0], bounds.max[0]]) {
          for (const y of [bounds.min[1], bounds.max[1]]) {
            for (const z of [bounds.min[2], bounds.max[2]]) {
              const ndc = new Vector3(x, y, z).project(cam);
              expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1);
              expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1);
            }
          }
        }
      }
    }
  });

  it('top looks straight down with screen-up = -Z, like the 2D view', () => {
    const cam = cameraFor('top', 1.6);
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    const right = new Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    expect(forward.y).toBeLessThan(-0.999);
    expect(up.z).toBeLessThan(-0.999);
    expect(right.x).toBeGreaterThan(0.999);
  });

  it('iso looks at the plan from its lower right, above the floor', () => {
    const c = presetCamera('iso', bounds, { fovDeg: CAMERA_FOV_DEG, aspect: 1.6 });
    expect(c.position[0]).toBeGreaterThan(c.target[0]);
    expect(c.position[2]).toBeGreaterThan(c.target[2]);
    expect(c.position[1]).toBeGreaterThan(c.target[1]);
  });

  it('fit keeps the current viewing direction', () => {
    const iso = presetCamera('iso', bounds, { fovDeg: CAMERA_FOV_DEG, aspect: 1.6 });
    const top = presetCamera('top', bounds, { fovDeg: CAMERA_FOV_DEG, aspect: 1.6 });
    const dir = directionOf(top);
    const fit = presetCamera('fit', bounds, {
      fovDeg: CAMERA_FOV_DEG,
      aspect: 1.6,
      currentDirection: dir ?? undefined,
    });
    expect(directionOf(fit)?.[1]).toBeCloseTo(directionOf(top)?.[1] ?? 0, 6);
    expect(directionOf(iso)?.[1]).toBeLessThan(0.9);
  });

  it('ignores walls that have no solid when sizing the scene', () => {
    const first = Object.values(doc.walls)[0];
    if (!first) throw new Error('fixture has no walls');
    const tiny = { ...first, id: 'tiny', a: { x: 5000, y: 5000 }, b: { x: 5000.2, y: 5000 }, heightCm: 500 };
    const walls = { ...doc.walls, tiny };
    expect(sceneBounds(computeWallGeometry(walls, doc.openings), walls, [])).toEqual(bounds);
  });

  it('frames an empty plan and sizes the sphere of a populated one', () => {
    const empty = sceneBounds(computeWallGeometry({}, {}), {}, []);
    expect(boundsRadius(empty)).toBeGreaterThan(1);
    expect(boundsRadius(bounds)).toBeGreaterThan(boundsRadius(empty));
  });
});

describe('exportBaseSize (R-64)', () => {
  it('keeps a landscape pane as it is', () => {
    expect(exportBaseSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('turns a portrait or square pane into a 3:2 landscape picture on the pane long side', () => {
    expect(exportBaseSize(405, 818)).toEqual({ width: 818, height: 818 / 1.5 });
    expect(exportBaseSize(500, 500)).toEqual({ width: 500, height: 500 / 1.5 });
  });
});

describe('exportSize (R-64)', () => {
  it('scales the canvas by 1x, 2x or 4x', () => {
    expect(exportSize(800, 600, 2, 8000)).toEqual({ width: 1600, height: 1200, effectiveScale: 2, capped: false });
  });

  it('caps the longest side at the GPU limit, keeping the aspect ratio, and says so', () => {
    const s = exportSize(2000, 1000, 4, 4096);
    expect(s.width).toBe(4096);
    expect(s.height).toBe(2048);
    expect(s.capped).toBe(true);
    expect(s.effectiveScale).toBeCloseTo(2.048, 6);
  });
});
