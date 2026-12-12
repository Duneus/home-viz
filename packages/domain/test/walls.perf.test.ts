import { describe, expect, it } from 'vitest';
import { computeWallGeometry, type Id, type Opening, type Wall } from '../src';
import { wall } from './support';

declare const performance: { now(): number };

/** 150 walls: a 10 x 9 grid of nodes (L, T and X joins) cut down to 150 edges, a door on every third wall. */
function grid150(): { walls: Record<Id, Wall>; openings: Record<Id, Opening> } {
  const walls: Record<Id, Wall> = {};
  const openings: Record<Id, Opening> = {};
  const step = 300;
  const edges: [number, number, number, number][] = [];
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) edges.push([x, y, x + 1, y]);
  for (let x = 0; x < 10; x++) for (let y = 0; y < 8; y++) edges.push([x, y, x, y + 1]);
  edges.slice(0, 150).forEach(([x0, y0, x1, y1], i) => {
    const id = `w${i}`;
    walls[id] = wall(id, { x: x0 * step, y: y0 * step }, { x: x1 * step, y: y1 * step }, i % 5 === 0 ? 20 : 12);
    if (i % 3 === 0) {
      openings[`o${i}`] = {
        id: `o${i}`,
        wallId: id,
        type: i % 2 === 0 ? 'door' : 'window',
        status: 'confirmed',
        offsetCm: 150,
        widthCm: 90,
        heightCm: 120,
        sillCm: i % 2 === 0 ? 0 : 90,
        hinge: 'start',
        swing: 'left',
        guessedType: null,
      };
    }
  });
  return { walls, openings };
}

describe('computeWallGeometry performance (A§11.2 WP-01 DoD)', () => {
  it('150-wall fixture: median over 20 runs is under 10 ms (target 2 ms)', () => {
    const { walls, openings } = grid150();
    expect(Object.keys(walls)).toHaveLength(150);
    for (let i = 0; i < 5; i++) computeWallGeometry(walls, openings); // warm-up (JIT)
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const geo = computeWallGeometry(walls, openings);
      times.push(performance.now() - t0);
      expect(Object.keys(geo.solids)).toHaveLength(150);
    }
    times.sort((a, b) => a - b);
    const median = ((times[9] as number) + (times[10] as number)) / 2;
    expect(median).toBeLessThan(10);
  });
});
