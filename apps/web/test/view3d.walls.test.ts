import { computeWallGeometry, type Opening, type Wall } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { type BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildWallsGeometry, CUTAWAY_HEIGHT_CM } from '../src/view3d/geometry/wallsGeometry';

const wall = (id: string, ax: number, ay: number, bx: number, by: number, heightCm = 260, thicknessCm = 20): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thicknessCm,
  heightCm,
  source: 'manual',
  confidence: null,
  detectionRunId: null,
});

const opening = (over: Partial<Opening> & Pick<Opening, 'id' | 'wallId'>): Opening => ({
  type: 'door',
  status: 'confirmed',
  offsetCm: 200,
  widthCm: 90,
  heightCm: 205,
  sillCm: 0,
  hinge: 'start',
  swing: 'left',
  guessedType: null,
  ...over,
});

const record = <T extends { id: string }>(...items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((i) => [i.id, i]));

function build(walls: Wall[], openings: Opening[] = [], cutawayHeightCm: number | null = null): BufferGeometry {
  const w = record(...walls);
  const geo = computeWallGeometry(w, record(...openings));
  return buildWallsGeometry(geo, w, { cutawayHeightCm });
}

interface Tri {
  a: Vector3;
  b: Vector3;
  c: Vector3;
  normal: Vector3;
}

function triangles(g: BufferGeometry): Tri[] {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const out: Tri[] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    out.push({
      a: new Vector3().fromBufferAttribute(pos, i),
      b: new Vector3().fromBufferAttribute(pos, i + 1),
      c: new Vector3().fromBufferAttribute(pos, i + 2),
      normal: new Vector3().fromBufferAttribute(nor, i),
    });
  }
  return out;
}

const area = (t: Tri) => new Vector3().subVectors(t.b, t.a).cross(new Vector3().subVectors(t.c, t.a)).length() / 2;

/** Does a ray (metres) travelling along +z at (x, y) cross the wall's front face? Front faces only. */
function hitsFromFront(g: BufferGeometry, x: number, y: number, z0 = -2): boolean {
  const mesh = new Mesh(g, new MeshBasicMaterial());
  const ray = new Raycaster(new Vector3(x, y, z0), new Vector3(0, 0, 1));
  return ray.intersectObject(mesh).length > 0;
}

describe('buildWallsGeometry', () => {
  it('extrudes one free wall into a closed box: 4 sides and a top, 10 triangles', () => {
    const g = build([wall('w', 0, 0, 400, 0)]);
    const tris = triangles(g);
    expect(tris).toHaveLength(10);
    const tops = tris.filter((t) => t.normal.y === 1);
    expect(tops).toHaveLength(2);
    expect(tops.reduce((s, t) => s + area(t), 0)).toBeCloseTo((400 * 20) / 1e4, 6); // plan area in m2
    expect(g.boundingBox?.max.y).toBeCloseTo(2.6, 6);
  });

  it('maps plan (x, y) cm to (x / 100, height / 100, y / 100)', () => {
    const g = build([wall('w', 100, 300, 500, 300, 240, 10)]);
    const box = g.boundingBox;
    expect(box?.min.x).toBeCloseTo(1, 6);
    expect(box?.max.x).toBeCloseTo(5, 6);
    expect(box?.min.z).toBeCloseTo(2.95, 6);
    expect(box?.max.z).toBeCloseTo(3.05, 6);
    expect(box?.max.y).toBeCloseTo(2.4, 6);
  });

  it('winds every triangle counter-clockwise seen from its normal, with unit finite normals', () => {
    const doc = fixtureDoc.apartment();
    const geo = computeWallGeometry(doc.walls, doc.openings);
    const tris = triangles(buildWallsGeometry(geo, doc.walls, { cutawayHeightCm: null }));
    expect(tris.length).toBeGreaterThan(200);
    for (const t of tris) {
      const n = new Vector3().subVectors(t.b, t.a).cross(new Vector3().subVectors(t.c, t.a));
      expect(Number.isFinite(n.lengthSq())).toBe(true);
      expect(n.dot(t.normal)).toBeGreaterThan(0);
      expect(t.normal.length()).toBeCloseTo(1, 6);
    }
  });

  it('leaves a hole for a confirmed door and none for a suggested one', () => {
    const w = wall('w', 0, 0, 400, 0);
    const door = opening({ id: 'd', wallId: 'w' });
    const confirmed = build([w], [door]);
    expect(hitsFromFront(confirmed, 2.0, 1.0)).toBe(false); // through the door
    expect(hitsFromFront(confirmed, 2.0, 2.3)).toBe(true); // lintel above 205 cm
    expect(hitsFromFront(confirmed, 0.5, 1.0)).toBe(true); // wall beside it
    const suggested = build([w], [{ ...door, status: 'suggested' }]);
    expect(hitsFromFront(suggested, 2.0, 1.0)).toBe(true);
  });

  it('closes a window with a sill below and a lintel above', () => {
    const win = opening({ id: 'win', wallId: 'w', type: 'window', widthCm: 120, heightCm: 120, sillCm: 90 });
    const g = build([wall('w', 0, 0, 400, 0)], [win]);
    expect(hitsFromFront(g, 2.0, 0.4)).toBe(true); // sill
    expect(hitsFromFront(g, 2.0, 1.5)).toBe(false); // glazing opening
    expect(hitsFromFront(g, 2.0, 2.4)).toBe(true); // lintel
    // the sill has a top face (the window ledge): an upward triangle at y = 0.9
    expect(triangles(g).some((t) => t.normal.y === 1 && Math.abs(t.a.y - 0.9) < 1e-6)).toBe(true);
  });

  it('shows the inner faces of a hole (jambs) from inside the opening', () => {
    const g = build([wall('w', 0, 0, 400, 0)], [opening({ id: 'd', wallId: 'w' })]);
    const mesh = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
    // a ray along the wall's length, through the opening at mid height, hits the jamb of the next piece
    const hit = new Raycaster(new Vector3(1.6, 1, 0), new Vector3(-1, 0, 0)).intersectObject(mesh);
    expect(hit.length).toBeGreaterThan(0);
  });

  describe('join caps', () => {
    const lWalls = (hB: number) => [wall('a', 0, 0, 400, 0, 260), wall('b', 400, 0, 400, 300, hB)];

    it('adds no cap faces between equally high walls: the mitre is inside the material', () => {
      const equal = triangles(build(lWalls(260)));
      // two free-standing boxes would have 20 triangles; the shared cap edge is skipped on both sides
      expect(equal.length).toBeLessThan(20);
      expect(equal.filter((t) => t.normal.y === 1).length).toBeGreaterThanOrEqual(4);
    });

    it('adds a cap quad above the lower wall where heights differ, so there is no hole', () => {
      const equal = triangles(build(lWalls(260))).length;
      const stepped = triangles(build(lWalls(200)));
      expect(stepped.length).toBe(equal + 2);
      // the extra quad spans 200..260 cm exactly and stands on the mitre line
      const quad = stepped.filter(
        (t) => Math.min(t.a.y, t.b.y, t.c.y) > 1.99 && Math.max(t.a.y, t.b.y, t.c.y) < 2.61 && t.normal.y === 0,
      );
      expect(quad).toHaveLength(2);
      for (const t of quad) {
        expect(Math.min(t.a.y, t.b.y, t.c.y)).toBeCloseTo(2.0, 6);
        expect(Math.max(t.a.y, t.b.y, t.c.y)).toBeCloseTo(2.6, 6);
      }
    });

    it('tops the L-room fixture with exactly the area of its mitred pieces', () => {
      const doc = fixtureDoc.lRoom();
      const geo = computeWallGeometry(doc.walls, doc.openings);
      const g = buildWallsGeometry(geo, doc.walls, { cutawayHeightCm: null });
      const topArea = triangles(g)
        .filter((t) => t.normal.y === 1)
        .reduce((s, t) => s + area(t), 0);
      const pieceArea = Object.values(geo.solids)
        .flatMap((s) => s.pieces)
        .reduce((s, p) => s + Math.abs(shoelace(p)), 0);
      expect(topArea).toBeCloseTo(pieceArea / 1e4, 4); // float32 positions
    });
  });

  describe('cutaway (R-58)', () => {
    it('clamps every wall to 100 cm', () => {
      const g = build([wall('w', 0, 0, 400, 0)], [], CUTAWAY_HEIGHT_CM);
      expect(g.boundingBox?.max.y).toBeCloseTo(1, 6);
    });

    it('drops a lintel that lies above the cut and keeps the part of a window below it', () => {
      const door = opening({ id: 'd', wallId: 'w' });
      const win = opening({
        id: 'win',
        wallId: 'w',
        type: 'window',
        offsetCm: 80,
        widthCm: 60,
        sillCm: 40,
        heightCm: 100,
      });
      const g = build([wall('w', 0, 0, 400, 0)], [door, win], CUTAWAY_HEIGHT_CM);
      expect(g.boundingBox?.max.y).toBeCloseTo(1, 6);
      expect(hitsFromFront(g, 2.0, 0.9)).toBe(false); // the door is open up to the cut
      expect(hitsFromFront(g, 0.8, 0.2)).toBe(true); // window sill still there
      expect(hitsFromFront(g, 0.8, 0.7)).toBe(false);
    });
  });

  it('skips walls shorter than 1 cm, which have no solid (WP-01), without crashing', () => {
    const walls = [wall('tiny', 100, 100, 100.4, 100), wall('w', 0, 0, 400, 0)];
    const geo = computeWallGeometry(record(...walls), {});
    expect(geo.solids.tiny).toBeUndefined();
    const g = build(walls);
    expect(triangles(g)).toHaveLength(10); // only the normal wall
    expect(g.boundingBox?.max.x).toBeCloseTo(4, 6);
    const onlyTiny = build([wall('tiny', 100, 100, 100.4, 100)]);
    expect(onlyTiny.getAttribute('position').count).toBe(0);
  });

  it('returns an empty geometry (no NaN bounds) for no walls', () => {
    const g = build([]);
    expect(g.getAttribute('position').count).toBe(0);
  });

  it('builds the 150-wall N-01 lattice quickly', () => {
    const doc = fixtureDoc.n01();
    const geo = computeWallGeometry(doc.walls, doc.openings);
    const runs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      buildWallsGeometry(geo, doc.walls, { cutawayHeightCm: null });
      runs.push(performance.now() - t0);
    }
    runs.sort((a, b) => a - b);
    expect(runs[2]).toBeLessThan(25); // A§7.8 estimates 1-2 ms; generous bound for a loaded CI machine
  });
});

function shoelace(poly: readonly { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (p && q) s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}
