import { buildTopology, type Vec2 } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { beginOpeningDrag } from '../../src/editor/gestures/openingDrag';
import type { GesturePointer } from '../../src/editor/gestures/types';
import { beginWallDrag } from '../../src/editor/gestures/wallDrag';
import { selectTool } from '../../src/editor/tools/select';
import { globalStore } from '../../src/store/globalStore';
import { ctxOf, ptr, selectOpenings, selectWalls, setupStore, steps, toastTexts } from './support';

const gp = (p: Vec2, o: Partial<GesturePointer> = {}): GesturePointer => ({
  world: p,
  toleranceCm: 10,
  alt: false,
  shift: false,
  sourceView: '2d',
  ...o,
});

afterEach(() => {
  globalStore.getState().setSettings({ snapping: true, grid: false });
});

describe('wallDrag: endpoint', () => {
  it('stretches the joined neighbours; the preview is the committed result and the commit is ONE step', () => {
    const store = setupStore(fixtureDoc.lRoom());
    const drag = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } }, gp({ x: 400, y: 0 }));
    expect(store.getState().gesture?.kind).toBe('wall-endpoint');
    drag.move(gp({ x: 450, y: -60 }));
    const preview = store.getState().gesture?.preview;
    expect(preview?.walls.w1?.b).toEqual({ x: 450, y: -60 });
    expect(preview?.walls.w2?.a).toEqual({ x: 450, y: -60 });
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 400, y: 0 }); // nothing committed yet
    drag.commit();
    expect(steps(store)).toBe(1);
    expect(store.getState().gesture).toBeNull();
    expect(store.getState().doc.walls).toEqual(preview?.walls);
    store.getState().undo();
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 400, y: 0 });
  });

  it('Esc (cancel) writes no step; a gesture without movement writes none either', () => {
    const store = setupStore(fixtureDoc.lRoom());
    const a = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } }, gp({ x: 400, y: 0 }));
    a.move(gp({ x: 420, y: 10 }));
    a.cancel();
    expect(store.getState().gesture).toBeNull();
    expect(steps(store)).toBe(0);
    const b = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } }, gp({ x: 400, y: 0 }));
    b.commit();
    expect(steps(store)).toBe(0);
  });

  it('Alt moves only that end, detaching it from the node, and does not snap', () => {
    const store = setupStore(fixtureDoc.lRoom());
    const drag = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } }, gp({ x: 400, y: 0 }));
    drag.move(gp({ x: 403, y: 7 }, { alt: true }));
    drag.commit();
    const { walls } = store.getState().doc;
    expect(walls.w1?.b).toEqual({ x: 403, y: 7 });
    expect(walls.w2?.a).toEqual({ x: 400, y: 0 });
    expect(buildTopology(walls).ends.w1?.b.kind).toBe('free');
  });

  it('snaps to another wall end (a join) and onto a centre-line (a T-attachment)', () => {
    const store = setupStore(fixtureDoc.tJunction());
    const stem = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'stem', end: 'b' } }, gp({ x: 200, y: 300 }));
    stem.move(gp({ x: 392, y: 6 }, { toleranceCm: 12 })); // 8 cm from the host's far end
    stem.commit();
    expect(store.getState().doc.walls.stem?.b).toEqual({ x: 400, y: 0 });
    const topo = buildTopology(store.getState().doc.walls);
    expect(topo.ends.stem?.b.kind).toBe('node');

    const lone = setupStore(fixtureDoc.tJunction());
    const drag = beginWallDrag(lone, { kind: 'endpoint', ref: { wallId: 'stem', end: 'b' } }, gp({ x: 200, y: 300 }));
    drag.move(gp({ x: 100, y: 5 }, { toleranceCm: 12 }));
    drag.commit();
    expect(lone.getState().doc.walls.stem?.b).toEqual({ x: 100, y: 0 });
    expect(buildTopology(lone.getState().doc.walls).ends.stem?.b.kind).toBe('tee');
  });

  it('keeps the last valid preview when the pointer goes somewhere impossible', () => {
    const store = setupStore(fixtureDoc.lRoom());
    const drag = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } }, gp({ x: 400, y: 0 }));
    drag.move(gp({ x: 450, y: 0 }));
    drag.move(gp({ x: 1e9, y: 0 })); // outside the world: the op throws, the preview stays
    expect(store.getState().gesture?.preview.walls.w1?.b).toEqual({ x: 450, y: 0 });
    drag.commit();
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 450, y: 0 });
  });

  it('announces openings that no longer fit, with an Undo that restores them (R-25)', () => {
    const doc = fixtureDoc.lRoom();
    Object.assign(doc.openings, fixtureDoc.apartment().openings.window ?? {});
    doc.openings.d = {
      id: 'd',
      wallId: 'w1',
      type: 'door',
      status: 'confirmed',
      offsetCm: 350,
      widthCm: 80,
      heightCm: 205,
      sillCm: 0,
      hinge: 'start',
      swing: 'left',
      guessedType: null,
    };
    const store = setupStore(doc);
    const drag = beginWallDrag(store, { kind: 'endpoint', ref: { wallId: 'w1', end: 'b' } }, gp({ x: 400, y: 0 }));
    drag.move(gp({ x: 200, y: 0 })); // the wall is cut in half: the door at 350 is gone
    drag.commit();
    expect(store.getState().doc.openings.d).toBeUndefined();
    expect(toastTexts(store).join()).toMatch(/1 opening no longer fits and was removed/);
    const toast = store.getState().toasts.find((t) => t.action?.label === 'Undo');
    toast?.action?.run();
    expect(store.getState().doc.openings.d).toBeDefined();
  });
});

describe('wallDrag: body', () => {
  it('moves the wall rigidly and stretches the walls joined at its ends; selected walls move together', () => {
    const store = setupStore(fixtureDoc.lRoom());
    globalStore.getState().setSettings({ snapping: false });
    const drag = beginWallDrag(store, { kind: 'body', wallIds: ['w1'] }, gp({ x: 200, y: 0 }));
    drag.move(gp({ x: 200, y: 40 }));
    drag.commit();
    const { walls } = store.getState().doc;
    expect(walls.w1).toMatchObject({ a: { x: 0, y: 40 }, b: { x: 400, y: 40 } });
    expect(walls.w2?.a).toEqual({ x: 400, y: 40 });
    expect(walls.w4?.b).toEqual({ x: 0, y: 40 });
    expect(steps(store)).toBe(1);
  });

  it('pulls an end of the wall onto a nearby wall end, or onto the grid when nothing else snaps', () => {
    const store = setupStore(fixtureDoc.lRoom());
    store.getState().execute('seed', (d) => {
      Object.assign(d.walls, { free: { ...d.walls.w1, id: 'free', a: { x: 100, y: 100 }, b: { x: 300, y: 100 } } });
    });
    const snapTo = beginWallDrag(store, { kind: 'body', wallIds: ['free'] }, gp({ x: 200, y: 100 }));
    snapTo.move(gp({ x: 298, y: 3 }, { toleranceCm: 10 })); // b lands 3 cm from the room's corner (400, 0)
    snapTo.commit();
    expect(store.getState().doc.walls.free?.b).toEqual({ x: 400, y: 0 });
    store.getState().undo();

    globalStore.getState().setSettings({ grid: true });
    const onGrid = beginWallDrag(store, { kind: 'body', wallIds: ['free'] }, gp({ x: 200, y: 100 }));
    onGrid.move(gp({ x: 207, y: 103 }, { toleranceCm: 1 }));
    onGrid.commit();
    expect(store.getState().doc.walls.free?.a).toEqual({ x: 105, y: 105 });
  });
});

describe('openingDrag', () => {
  const twoDoors = () => {
    const doc = fixtureDoc.lRoom();
    for (const [id, offset] of [
      ['a', 100],
      ['b', 300],
    ] as const) {
      doc.openings[id] = {
        id,
        wallId: 'w1',
        type: 'door',
        status: 'confirmed',
        offsetCm: offset,
        widthCm: 80,
        heightCm: 205,
        sillCm: 0,
        hinge: 'start',
        swing: 'left',
        guessedType: null,
      };
    }
    return setupStore(doc);
  };

  it('moves along the wall and slides to a stop 5 cm from the neighbour; it never shrinks', () => {
    const store = twoDoors();
    const drag = beginOpeningDrag(store, 'a', 'body', gp({ x: 100, y: 0 }));
    drag.move(gp({ x: 150, y: 0 }));
    expect(store.getState().gesture?.preview.openings.a?.offsetCm).toBe(150);
    drag.move(gp({ x: 290, y: 0 })); // would overlap door b (260..340)
    const a = store.getState().gesture?.preview.openings.a;
    expect(a?.widthCm).toBe(80);
    expect(a?.offsetCm).toBeCloseTo(300 - 40 - 5 - 40, 6);
    drag.commit();
    expect(store.getState().doc.openings.a?.widthCm).toBe(80);
    expect(steps(store)).toBe(1);
  });

  it('stops at the clear span at the other end', () => {
    const store = twoDoors();
    const drag = beginOpeningDrag(store, 'a', 'body', gp({ x: 100, y: 0 }));
    drag.move(gp({ x: -500, y: 0 }));
    drag.commit();
    const a = store.getState().doc.openings.a;
    expect((a?.offsetCm ?? 0) - 40).toBeCloseTo(6, 6); // the half thickness of the wall it meets
  });

  it('resizes from an end, keeps the other end fixed, at least 30 cm and not into the neighbour', () => {
    const store = twoDoors();
    const drag = beginOpeningDrag(store, 'a', 'end', gp({ x: 140, y: 0 }));
    drag.move(gp({ x: 180, y: 0 })); // end 140 -> 180: width 120, start stays at 60
    expect(store.getState().gesture?.preview.openings.a).toMatchObject({ offsetCm: 120, widthCm: 120 });
    drag.move(gp({ x: 0, y: 0 }));
    expect(store.getState().gesture?.preview.openings.a?.widthCm).toBe(30);
    drag.move(gp({ x: 900, y: 0 }));
    expect(store.getState().gesture?.preview.openings.a?.offsetCm).toBeCloseTo((60 + 255) / 2, 6); // stops 5 cm before b
    drag.cancel();
    expect(steps(store)).toBe(0);
    expect(store.getState().doc.openings.a?.widthCm).toBe(80);
  });
});

describe('selectStructure through the Select tool', () => {
  const run = (store: ReturnType<typeof setupStore>, from: Vec2, to: Vec2, o = {}) => {
    const c = ctxOf(store);
    selectTool.onPointerDown?.(ptr(from, o), c);
    selectTool.onPointerMove?.(ptr({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, o), c);
    selectTool.onPointerMove?.(ptr(to, o), c);
    selectTool.onPointerUp?.(ptr(to, o), c);
  };
  afterEach(() => selectTool.deactivate?.(ctxOf(setupStore())));

  it('a click selects a wall; dragging a selected wall end handle moves the end, one step', () => {
    const store = setupStore(fixtureDoc.lRoom());
    run(store, { x: 200, y: 0 }, { x: 200, y: 0 });
    expect(store.getState().selection).toEqual({ kind: 'structure', wallIds: ['w1'], openingIds: [] });
    run(store, { x: 400, y: 0 }, { x: 440, y: -60 });
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 440, y: -60 });
    expect(steps(store)).toBe(1);
    expect(store.getState().gesture).toBeNull();
  });

  it('dragging an unselected wall selects it and moves its body', () => {
    const store = setupStore(fixtureDoc.lRoom());
    globalStore.getState().setSettings({ snapping: false });
    run(store, { x: 200, y: 300 }, { x: 200, y: 340 });
    expect(store.getState().selection).toMatchObject({ wallIds: ['w3'] });
    expect(store.getState().doc.walls.w3).toMatchObject({ a: { x: 400, y: 340 }, b: { x: 0, y: 340 } });
  });

  it('dragging an opening body moves it along its wall', () => {
    const doc = fixtureDoc.lRoom();
    Object.assign(doc.openings, {
      c: { ...fixtureDoc.withSuggestedOpenings().openings['c-door'], id: 'c', wallId: 'w1', offsetCm: 100 },
    });
    const store = setupStore(doc);
    selectOpenings(store, 'c');
    run(store, { x: 100, y: 0 }, { x: 160, y: 0 });
    expect(store.getState().doc.openings.c?.offsetCm).toBe(160);
  });

  it('with several walls selected, dragging one of them moves the whole selection', () => {
    const store = setupStore(fixtureDoc.lRoom());
    globalStore.getState().setSettings({ snapping: false });
    selectWalls(store, 'w1', 'w3');
    run(store, { x: 200, y: 0 }, { x: 200, y: 30 });
    const { walls } = store.getState().doc;
    expect(walls.w1?.a.y).toBe(30);
    expect(walls.w3?.a.y).toBe(330);
  });
});
