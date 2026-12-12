import { describe, expect, it } from 'vitest';
import { buildTopology, JOIN_TOLERANCE_CM } from '../src';
import { fixtureDoc } from '../src/testing';
import { wall, walls } from './support';

describe('buildTopology', () => {
  it('joins endpoints at exactly the tolerance and not beyond', () => {
    const near = buildTopology(
      walls(
        wall('a', { x: 0, y: 0 }, { x: 100, y: 0 }),
        wall('b', { x: 100 + JOIN_TOLERANCE_CM, y: 0 }, { x: 100, y: 100 }),
      ),
    );
    expect(Object.keys(near.nodes)).toEqual(['a:b']);
    const far = buildTopology(
      walls(wall('a', { x: 0, y: 0 }, { x: 100, y: 0 }), wall('b', { x: 100.6, y: 0 }, { x: 100, y: 100 })),
    );
    expect(Object.keys(far.nodes)).toEqual([]);
    expect(far.ends.a?.b).toEqual({ kind: 'free' });
  });

  it('node point is the first member (sorted by wall id, then end)', () => {
    const topo = buildTopology(
      walls(wall('z', { x: 0.2, y: 0 }, { x: 0, y: 100 }), wall('b', { x: 100, y: 100 }, { x: 0, y: 0 })),
    );
    const node = Object.values(topo.nodes)[0];
    expect(node?.members).toEqual([
      { wallId: 'b', end: 'b' },
      { wallId: 'z', end: 'a' },
    ]);
    expect(node?.point).toEqual({ x: 0, y: 0 });
    expect(node?.id).toBe('b:b');
  });

  it('classifies a stem ending on a host interior as a tee with its approach side', () => {
    const topo = buildTopology(fixtureDoc.tJunction().walls);
    expect(topo.ends.stem?.a).toEqual({ kind: 'tee', hostWallId: 'host', sOnHostCm: 200, approach: 'right' });
    expect(topo.ends.stem?.b).toEqual({ kind: 'free' });
    expect(topo.ends.host).toEqual({ a: { kind: 'free' }, b: { kind: 'free' } });
    expect(topo.teesOnHost.host).toEqual([{ wallId: 'stem', end: 'a' }]);
  });

  it('left approach: stem on the visual left of the host direction', () => {
    const topo = buildTopology(
      walls(wall('h', { x: 0, y: 0 }, { x: 400, y: 0 }), wall('s', { x: 200, y: 0 }, { x: 200, y: -300 })),
    );
    expect(topo.ends.s?.a).toMatchObject({ kind: 'tee', approach: 'left' });
  });

  it('a tee within tolerance of the host line counts; an endpoint within tolerance of the host end is a node, not a tee', () => {
    const tee = buildTopology(
      walls(wall('h', { x: 0, y: 0 }, { x: 400, y: 0 }), wall('s', { x: 200, y: 0.5 }, { x: 200, y: 300 })),
    );
    expect(tee.ends.s?.a.kind).toBe('tee');
    const off = buildTopology(
      walls(wall('h', { x: 0, y: 0 }, { x: 400, y: 0 }), wall('s', { x: 200, y: 0.6 }, { x: 200, y: 300 })),
    );
    expect(off.ends.s?.a.kind).toBe('free');
    const endNode = buildTopology(
      walls(wall('h', { x: 0, y: 0 }, { x: 400, y: 0 }), wall('s', { x: 400, y: 0.3 }, { x: 400, y: 300 })),
    );
    expect(endNode.ends.s?.a.kind).toBe('node');
    expect(Object.keys(endNode.teesOnHost)).toEqual([]);
  });

  it('node precedence: two endpoints on the host interior form a node, the host stays free there', () => {
    const topo = buildTopology(
      walls(
        wall('h', { x: 0, y: 0 }, { x: 400, y: 0 }),
        wall('up', { x: 200, y: 0 }, { x: 200, y: -300 }),
        wall('down', { x: 200, y: 0 }, { x: 200, y: 300 }),
      ),
    );
    expect(topo.ends.up?.a.kind).toBe('node');
    expect(topo.ends.down?.a.kind).toBe('node');
    expect(topo.teesOnHost).toEqual({});
  });

  it('an X node of four walls has four members', () => {
    const topo = buildTopology(fixtureDoc.xJunction().walls);
    const nodes = Object.values(topo.nodes);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.members).toHaveLength(4);
    expect(nodes[0]?.point).toEqual({ x: 200, y: 200 });
  });

  it('clusters transitively and skips walls shorter than MIN_WALL_LENGTH_CM', () => {
    const topo = buildTopology(
      walls(
        wall('a', { x: 0, y: 0 }, { x: 100, y: 0 }),
        wall('b', { x: 100.4, y: 0 }, { x: 100, y: 100 }),
        wall('c', { x: 100.8, y: 0 }, { x: 200, y: 0 }),
        wall('tiny', { x: 5, y: 5 }, { x: 5.5, y: 5 }),
      ),
    );
    expect(Object.values(topo.nodes)[0]?.members).toHaveLength(3);
    expect(topo.ends.tiny).toBeUndefined();
  });

  it('is deterministic for any insertion order', () => {
    const doc = fixtureDoc.apartment();
    const reversed = Object.fromEntries(Object.entries(doc.walls).reverse());
    expect(buildTopology(reversed)).toEqual(buildTopology(doc.walls));
  });
});
