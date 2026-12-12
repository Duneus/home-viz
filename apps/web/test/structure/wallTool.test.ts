import { buildTopology } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { wallTool } from '../../src/editor/tools/wall';
import { globalStore } from '../../src/store/globalStore';
import { ctxOf, key, ptr, setupStore, steps, toastTexts, wallsOf } from './support';

const store0 = () => setupStore();
let current = store0();

function click(x: number, y: number, o = {}) {
  const c = ctxOf(current);
  wallTool.onHover?.(ptr({ x, y }, o), c);
  wallTool.onPointerDown?.(ptr({ x, y }, o), c);
  wallTool.onPointerUp?.(ptr({ x, y }, o), c);
}
const hover = (x: number, y: number, o = {}) => wallTool.onHover?.(ptr({ x, y }, o), ctxOf(current));
const press = (k: string) => wallTool.onKeyDown?.(key(k), ctxOf(current)) === true;
const chainOverlay = () => {
  const o = current.getState().toolOverlay;
  return o?.kind === 'wall-chain' ? o : null;
};

afterEach(() => {
  wallTool.deactivate?.(ctxOf(current));
  globalStore.getState().setSettings({ snapping: true, grid: false });
});

describe('wall tool (R-22)', () => {
  it('draws a chain: every click commits one wall as one history step, joined at exact coordinates', () => {
    current = store0();
    click(0, 0);
    expect(wallsOf(current)).toHaveLength(0); // the first click only starts the chain
    click(300, 0);
    click(300, 200);
    expect(wallsOf(current)).toHaveLength(2);
    expect(steps(current)).toBe(2);
    const [w1, w2] = wallsOf(current);
    expect(w1?.b).toEqual(w2?.a);
    expect(w1?.thicknessCm).toBe(12); // the project default
    expect(w1?.source).toBe('manual');
    expect(Object.keys(buildTopology(current.getState().doc.walls).nodes)).toHaveLength(1);
  });

  it('the rubber band follows the pointer with its snapped position', () => {
    current = store0();
    click(0, 0);
    hover(200, 3); // within 5 degrees of horizontal: snaps to the angle, projected onto it
    const o = chainOverlay();
    expect(o?.points).toEqual([{ x: 0, y: 0 }]);
    expect(o?.cursor?.y).toBeCloseTo(0, 6);
    expect(o?.snap).toMatchObject({ kind: 'angle', angleDeg: 0 });
  });

  it('snaps to existing endpoints (a join) and centre-lines (a T-attachment); Alt turns snapping off', () => {
    current = store0();
    current.getState().execute('seed', (d) => {
      Object.assign(d.walls, fixtureDoc.tJunction().walls);
    });
    click(400, 4); // near the host's end: starts exactly there
    click(399, 100);
    const drawn = wallsOf(current).find((w) => w.id !== 'host' && w.id !== 'stem');
    expect(drawn?.a).toEqual({ x: 400, y: 0 });
    wallTool.cancel?.(ctxOf(current));

    click(100, 3); // on the host's centre-line: the point is pulled onto the line
    expect(chainOverlay()?.points[0]).toEqual({ x: 100, y: 0 });
    wallTool.cancel?.(ctxOf(current));

    hover(100, 3, { alt: true });
    expect(chainOverlay()?.cursor).toEqual({ x: 100, y: 3 });
    expect(chainOverlay()?.snap).toBeNull();
  });

  it('closing the loop on the first corner ends the chain; a click on the last corner (double-click) ends it without a wall', () => {
    current = store0();
    for (const [x, y] of [
      [0, 0],
      [300, 0],
      [300, 200],
      [0, 200],
      [0, 0],
    ] as const) {
      click(x, y);
    }
    expect(wallsOf(current)).toHaveLength(4);
    expect(chainOverlay()).toBeNull(); // the chain ended itself

    click(500, 0);
    click(600, 0);
    click(600, 0); // the second press of a double-click
    expect(wallsOf(current)).toHaveLength(5);
    expect(chainOverlay()?.points ?? []).toEqual([]);
  });

  it('Enter ends the chain; Esc drops only the rubber band and keeps the drawn walls', () => {
    current = store0();
    click(0, 0);
    click(200, 0);
    expect(press('Enter')).toBe(true);
    expect(chainOverlay()).toBeNull();
    click(0, 100);
    click(200, 100);
    expect(wallTool.cancel?.(ctxOf(current))).toBe(true);
    expect(wallsOf(current)).toHaveLength(2);
    expect(wallTool.cancel?.(ctxOf(current))).toBe(false); // nothing left to cancel: the Esc cascade moves on
  });

  it('typing digits and Enter sets the exact length in the pointer direction; Backspace edits; keys are captured only during a chain', () => {
    current = store0();
    expect(press('1')).toBe(false); // no chain: the view shortcut keeps its key
    click(0, 0);
    hover(180, 0);
    for (const k of '250') press(k);
    expect(chainOverlay()?.typed).toBe('250');
    press('Backspace');
    press('0');
    press(',');
    press(','); // "250,," is not a length: typing it is allowed, Enter refuses it
    press('Enter');
    expect(toastTexts(current).join()).toMatch(/Enter a length/);
    expect(wallsOf(current)).toHaveLength(0);
    press('Backspace');
    press('Backspace');
    press('Enter');
    const w = wallsOf(current)[0];
    expect(w?.a).toEqual({ x: 0, y: 0 });
    expect(w?.b.x).toBeCloseTo(250, 6);
    expect(w?.b.y).toBeCloseTo(0, 6);
    expect(chainOverlay()?.points).toHaveLength(2); // the chain continues from the new corner
  });

  it('typed lengths accept metres', () => {
    current = store0();
    click(0, 0);
    hover(0, 100);
    for (const k of '1.6m') press(k);
    press('Enter');
    expect(wallsOf(current)[0]?.b.y).toBeCloseTo(160, 6);
  });

  it('undoing the last segment steps the chain back one corner; redo ends it', () => {
    current = store0();
    click(0, 0);
    click(200, 0);
    click(200, 150);
    current.getState().undo();
    expect(wallsOf(current)).toHaveLength(1);
    expect(chainOverlay()?.points).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
    click(200, 90); // continues from the corner that is still a wall end
    expect(wallsOf(current)).toHaveLength(2);
    expect(wallsOf(current)[1]?.a).toEqual({ x: 200, y: 0 });
    current.getState().undo();
    current.getState().redo();
    expect(chainOverlay()).toBeNull();
  });

  it('refuses a wall shorter than the minimum with a toast and writes nothing', () => {
    current = store0();
    const zoomedIn = { alt: true, cmPerScreenPx: 0.05 };
    click(0, 0, zoomedIn);
    click(0.7, 0, zoomedIn); // 14 screen px away, but only 0.7 cm
    expect(wallsOf(current)).toHaveLength(0);
    expect(toastTexts(current).join()).toMatch(/too short/);
  });

  it('snaps to the 5 cm grid when it is on and nothing else snaps', () => {
    current = store0();
    globalStore.getState().setSettings({ grid: true });
    click(102, 98);
    click(303, 141);
    const w = wallsOf(current)[0];
    expect(w?.a).toEqual({ x: 100, y: 100 });
    expect(w?.b).toEqual({ x: 305, y: 140 });
  });

  it('a press-drag-release draws one wall from the press point to the release point', () => {
    current = store0();
    const c = ctxOf(current);
    wallTool.onPointerDown?.(ptr({ x: 10, y: 10 }), c);
    wallTool.onPointerMove?.(ptr({ x: 150, y: 10 }), c);
    wallTool.onPointerUp?.(ptr({ x: 210, y: 10 }), c);
    expect(wallsOf(current)).toHaveLength(1);
    expect(wallsOf(current)[0]?.b.x).toBeCloseTo(210, 6);
  });
});
