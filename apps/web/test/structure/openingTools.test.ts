import { clearSpanOf, OPENING_DEFAULTS, type Opening } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { doorTool } from '../../src/editor/tools/door';
import type { Tool } from '../../src/editor/tools/types';
import { windowTool } from '../../src/editor/tools/window';
import { ctxOf, openingsOf, ptr, setupStore, steps, toastTexts } from './support';

let store = setupStore(fixtureDoc.lRoom());
const click = (tool: Tool, x: number, y: number, o = {}) => {
  const c = ctxOf(store);
  tool.onHover?.(ptr({ x, y }, o), c);
  tool.onPointerDown?.(ptr({ x, y }, o), c);
  tool.onPointerUp?.(ptr({ x, y }, o), c);
};
const preview = () => {
  const o = store.getState().toolOverlay;
  return o?.kind === 'opening-preview' ? o : null;
};

afterEach(() => {
  doorTool.deactivate?.(ctxOf(store));
  windowTool.deactivate?.(ctxOf(store));
});

describe('door and window tools (R-24, slide then shrink)', () => {
  it('places a door with the default size, centred under the pointer, and selects it', () => {
    store = setupStore(fixtureDoc.lRoom());
    click(doorTool, 200, 2); // top wall (0,0)-(400,0)
    const [door] = openingsOf(store);
    expect(door).toMatchObject({
      type: 'door',
      status: 'confirmed',
      wallId: 'w1',
      widthCm: OPENING_DEFAULTS.door.widthCm,
      heightCm: 205,
      sillCm: 0,
    });
    expect(door?.offsetCm).toBeCloseTo(200, 6);
    expect(store.getState().selection).toEqual({ kind: 'structure', wallIds: [], openingIds: [door?.id] });
    expect(steps(store)).toBe(1);
  });

  it('an 80 cm door clicked 10 cm from the start of the clear span slides to the stop and keeps its full width', () => {
    store = setupStore(fixtureDoc.lRoom());
    const span = clearSpanOf(store.getState().doc.walls, 'w1');
    click(doorTool, span.startCm + 10, 0);
    const [door] = openingsOf(store) as [Opening];
    expect(door.widthCm).toBe(80);
    expect(door.offsetCm - door.widthCm / 2).toBeCloseTo(span.startCm, 6);
  });

  it('the hover preview is exactly the opening a click would place', () => {
    store = setupStore(fixtureDoc.lRoom());
    const span = clearSpanOf(store.getState().doc.walls, 'w1');
    doorTool.onHover?.(ptr({ x: span.startCm + 10, y: 0 }), ctxOf(store));
    expect(preview()).toMatchObject({ wallId: 'w1', type: 'door' });
    const shown = preview()?.offsetCm ?? Number.NaN;
    expect(shown - 40).toBeCloseTo(span.startCm, 6);
    click(doorTool, span.startCm + 10, 0);
    expect(openingsOf(store)[0]?.offsetCm).toBeCloseTo(shown, 6);
  });

  it('no preview away from walls; the window tool places a window with its sill', () => {
    store = setupStore(fixtureDoc.lRoom());
    windowTool.onHover?.(ptr({ x: 200, y: 150 }), ctxOf(store)); // the middle of the room
    expect(preview()).toBeNull();
    click(windowTool, 400, 150); // the east wall
    expect(openingsOf(store)[0]).toMatchObject({
      type: 'window',
      widthCm: 120,
      heightCm: 120,
      sillCm: 90,
      wallId: 'w2',
    });
  });

  it('Shift with the door tool places a passage: no leaf, default size of a passage', () => {
    store = setupStore(fixtureDoc.lRoom());
    click(doorTool, 200, 0, { shift: true });
    expect(openingsOf(store)[0]).toMatchObject({ type: 'passage', widthCm: 90, heightCm: 205, sillCm: 0 });
  });

  it('keeps 5 cm between openings: a second door clicked on the first one slides next to it', () => {
    store = setupStore(fixtureDoc.lRoom());
    click(doorTool, 200, 0);
    click(doorTool, 205, 0);
    const [a, b] = openingsOf(store) as [Opening, Opening];
    expect(Math.abs(a.offsetCm - b.offsetCm)).toBeCloseTo(80 + 5, 6);
    expect(b.widthCm).toBe(80);
  });

  it('says so when a wall has no room left for the opening', () => {
    store = setupStore(fixtureDoc.lRoom());
    store.getState().execute('narrow', (d) => {
      d.walls.w1 = { ...d.walls.w1, b: { x: 60, y: 0 } } as never;
      d.walls.w2 = { ...d.walls.w2, a: { x: 60, y: 0 } } as never;
    });
    click(windowTool, 30, 0); // 48 cm of clear span: a window may shrink to it, but a 20 cm sliver may not exist
    const room = openingsOf(store)[0];
    expect(room?.widthCm).toBeLessThan(48.01);
    click(doorTool, 30, 0); // now the remaining free span is under 30 cm
    expect(toastTexts(store).join()).toMatch(/no room/i);
    expect(openingsOf(store)).toHaveLength(1);
  });

  it('a door opens toward the side of the wall the pointer is on', () => {
    store = setupStore(fixtureDoc.lRoom());
    click(doorTool, 100, 4); // below the centre-line = the right side of a wall running a -> b
    click(doorTool, 300, -4);
    const [a, b] = openingsOf(store) as [Opening, Opening];
    expect([a.swing, b.swing]).toEqual(['right', 'left']);
  });
});
