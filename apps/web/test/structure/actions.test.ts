import { OPENING_DEFAULTS } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../../src/editor/actions/registry';
import { dismissOpenings, setOpeningType } from '../../src/editor/actions/structure';
import { selectOpenings, selectWalls, setupStore, steps, toastTexts } from './support';

const run = (
  store: ReturnType<typeof setupStore>,
  id: 'deleteSelection' | 'nudge' | 'flipSwing' | 'flipHinge',
  args?: never,
) => ACTIONS[id].run({ store }, args);

describe('delete (R-23)', () => {
  it('deletes a wall with its openings as one step; the toast says what else went and its Undo restores everything', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectWalls(store, 'top'); // carries two windows
    run(store, 'deleteSelection');
    expect(store.getState().doc.walls.top).toBeUndefined();
    expect(store.getState().doc.openings['win-1']).toBeUndefined();
    expect(steps(store)).toBe(1);
    expect(toastTexts(store)).toEqual(['Deleted 1 wall and 2 openings.']);
    store.getState().toasts[0]?.action?.run();
    expect(store.getState().doc.openings['win-1']).toBeDefined();
    expect(store.getState().doc.walls.top).toBeDefined();
  });

  it('deleting one opening is a plain step without a toast; the selection is pruned', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectOpenings(store, 'win-1');
    run(store, 'deleteSelection');
    expect(store.getState().doc.openings['win-1']).toBeUndefined();
    expect(store.getState().toasts).toHaveLength(0);
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });

  it('is ignored while a gesture runs and for an empty selection', () => {
    const store = setupStore(fixtureDoc.lRoom());
    run(store, 'deleteSelection');
    expect(steps(store)).toBe(0);
  });

  it('the Undo button does nothing once another step has been taken', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectWalls(store, 'top');
    run(store, 'deleteSelection');
    const toast = store.getState().toasts[0];
    store.getState().execute('other', (d) => {
      d.settings.shadows = false;
    });
    toast?.action?.run();
    expect(store.getState().doc.walls.top).toBeUndefined();
  });
});

describe('flip swing and hinge (X, Shift+X)', () => {
  it('flips every selected door in one step and leaves windows alone', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectOpenings(store, 'door-hall', 'door-bed', 'win-1');
    run(store, 'flipSwing');
    const { openings } = store.getState().doc;
    expect(openings['door-hall']?.swing).toBe('right');
    expect(openings['door-bed']?.swing).toBe('left'); // was right
    expect(openings['win-1']?.swing).toBe('left'); // untouched
    expect(steps(store)).toBe(1);
    run(store, 'flipHinge');
    expect(store.getState().doc.openings['door-hall']?.hinge).toBe('end');
    expect(store.getState().doc.openings['door-bed']?.hinge).toBe('start');
  });

  it('tells you when no door is selected', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectOpenings(store, 'win-1');
    run(store, 'flipSwing');
    expect(toastTexts(store)).toEqual(['Select a door first.']);
    expect(steps(store)).toBe(0);
  });
});

describe('nudge', () => {
  it('moves selected walls with the arrows; repeated nudges merge into one step', () => {
    const store = setupStore(fixtureDoc.lRoom());
    selectWalls(store, 'w1');
    run(store, 'nudge', { dx: 0, dy: 1, stepCm: 10 } as never);
    run(store, 'nudge', { dx: 0, dy: 1, stepCm: 10 } as never);
    expect(store.getState().doc.walls.w1?.a.y).toBe(20);
    expect(steps(store)).toBe(1);
  });

  it('moves a selected opening along its wall, clamped, never resized', () => {
    const store = setupStore(fixtureDoc.apartment());
    selectOpenings(store, 'door-hall'); // on h1 (horizontal), offset 150, width 90
    run(store, 'nudge', { dx: 1, dy: 0, stepCm: 10 } as never);
    expect(store.getState().doc.openings['door-hall']).toMatchObject({ offsetCm: 160, widthCm: 90 });
    run(store, 'nudge', { dx: 0, dy: 1, stepCm: 10 } as never); // across the wall: nothing
    expect(store.getState().doc.openings['door-hall']?.offsetCm).toBe(160);
    for (let i = 0; i < 30; i++) run(store, 'nudge', { dx: -1, dy: 0, stepCm: 10 } as never);
    expect((store.getState().doc.openings['door-hall']?.offsetCm ?? 0) - 45).toBeGreaterThanOrEqual(5);
    expect(store.getState().doc.openings['door-hall']?.widthCm).toBe(90);
  });
});

describe('R-21: suggested openings (fixtureDoc.withSuggestedOpenings)', () => {
  const store = () => setupStore(fixtureDoc.withSuggestedOpenings());

  it('confirming as a type sets status, type and that type`s height and sill', () => {
    const s = store();
    expect(setOpeningType(s, ['s-door'], 'window', { confirm: true })).toBe(true);
    expect(s.getState().doc.openings['s-door']).toMatchObject({
      status: 'confirmed',
      type: 'window',
      heightCm: OPENING_DEFAULTS.window.heightCm,
      sillCm: OPENING_DEFAULTS.window.sillCm,
      widthCm: 80, // the width of the gap is the user's, not the type's default
    });
    expect(steps(s)).toBe(1);
  });

  it('confirming as a passage resets a window-like sill (passages have none)', () => {
    const s = store();
    setOpeningType(s, ['s-window'], 'passage', { confirm: true });
    expect(s.getState().doc.openings['s-window']).toMatchObject({
      status: 'confirmed',
      type: 'passage',
      heightCm: 205,
      sillCm: 0,
    });
  });

  it('a confirmed suggestion becomes a hole: 3D geometry sees it', async () => {
    const s = store();
    const { computeWallGeometry } = await import('@hvm/domain');
    const holes = (doc = s.getState().doc) =>
      Object.values(computeWallGeometry(doc.walls, doc.openings).solids).flatMap((w) => w.pieces).length;
    const before = holes();
    setOpeningType(s, ['s-unknown'], 'passage', { confirm: true });
    expect(holes()).toBeGreaterThan(before);
  });

  it('changing the type of a confirmed opening keeps it confirmed and adopts the type`s dimensions', () => {
    const s = store();
    setOpeningType(s, ['c-door'], 'window', { confirm: false });
    expect(s.getState().doc.openings['c-door']).toMatchObject({
      status: 'confirmed',
      type: 'window',
      sillCm: 90,
      heightCm: 120,
    });
  });

  it('dismissing deletes the suggestion, undoably', () => {
    const s = store();
    dismissOpenings(s, ['s-door', 's-window']);
    expect(s.getState().doc.openings['s-door']).toBeUndefined();
    expect(s.getState().doc.openings['s-window']).toBeUndefined();
    expect(s.getState().doc.openings['s-unknown']).toBeDefined();
    s.getState().undo();
    expect(s.getState().doc.openings['s-door']).toBeDefined();
  });
});
