import { describe, expect, it } from 'vitest';
import { runDetection } from '../src';
import { emptyMask, fillRect, inputFor, rgbaFromMask } from './helpers';

/**
 * A 9 x 6 m room (20 cm walls) split by a vertical partition at x = 400 px and a horizontal partition from the left
 * wall to that partition at y = 280 px. The door in the horizontal partition has its jamb `stubPx` from the face of the
 * vertical partition (0 = the jamb is the face).
 */
function plan(stubPx: number): ReturnType<typeof rgbaFromMask> {
  const m = emptyMask(760, 560);
  fillRect(m, 94, 74, 707, 87); // top
  fillRect(m, 94, 474, 707, 487); // bottom
  fillRect(m, 94, 74, 107, 487); // left
  fillRect(m, 694, 74, 707, 487); // right
  fillRect(m, 397, 87, 404, 474); // vertical partition, face at x = 397
  const doorWidth = 60; // 90 cm
  const jamb = 397 - stubPx - doorWidth;
  fillRect(m, 107, 277, jamb, 284); // horizontal partition up to the door
  if (stubPx > 0) fillRect(m, 397 - stubPx, 277, 397, 284); // 10 cm stub of wall against the vertical partition
  return rgbaFromMask(m);
}

describe('a door right next to a corner (end-gap bridge)', () => {
  for (const [name, stubPx] of [
    ['0 cm', 0],
    ['10 cm', 7],
  ] as const) {
    it(`bridges the horizontal partition to the vertical one with the jamb ${name} from the face`, () => {
      const r = runDetection(inputFor(plan(stubPx), 1.5));
      expect(r.outcome).not.toBe('failed');
      const centreX = 400.5 * 1.5;
      const partition = r.walls.find(
        (w) =>
          Math.abs(w.a.y - 280.5 * 1.5) < 6 &&
          Math.abs(w.b.y - 280.5 * 1.5) < 6 &&
          Math.max(w.a.x, w.b.x) > centreX - 8,
      );
      expect(partition, 'the partition reaches the vertical one').toBeDefined();
      const end = (partition?.a.x ?? 0) > (partition?.b.x ?? 0) ? partition?.a : partition?.b;
      expect(Math.abs((end?.x ?? 0) - centreX)).toBeLessThan(2);
      // the doorway is suggested: 90 cm wide, its centre 45 cm + stub before the face of the vertical partition
      const o = r.openings.find((op) => op.wallTempId === partition?.tempId);
      expect(o, 'a suggested opening on the partition').toBeDefined();
      expect(Math.abs((o?.widthCm ?? 0) - 90)).toBeLessThan(15);
      const wallStartX = Math.min(partition?.a.x ?? 0, partition?.b.x ?? 0);
      const faceX = 397 * 1.5;
      const expectedCentre = faceX - stubPx * 1.5 - 45 - wallStartX;
      expect(Math.abs((o?.offsetCm ?? 0) - expectedCentre)).toBeLessThan(15);
    });
  }
});
