import { DomainError, type ProjectDoc } from '@hvm/domain';
import { describe, expect, it } from 'vitest';
import type { GestureInit } from '../src/store/gesture';
import {
  addPlacement,
  baseDoc,
  createLayout,
  deleteLayout,
  deleteWall,
  L1,
  L2,
  makeStore,
  moveOpening,
  moveWall,
  placement,
  setCalibration,
  setFloorColor,
  setPose,
  writeNaN,
} from './support/stubOps';

describe('execute', () => {
  it('runs an op as one history step and returns its report', () => {
    const store = makeStore();
    const report = store.getState().execute('Rescale', (d) => {
      d.settings.floorColor = '#000000';
      return { k: 2 };
    });
    expect(report).toEqual({ k: 2 });
    const s = store.getState();
    expect(s.docVersion).toBe(1);
    expect(s.history.past.map((h) => h.label)).toEqual(['Rescale']);
    expect(s.doc.settings.floorColor).toBe('#000000');
  });

  it('keeps the committed doc frozen', () => {
    const store = makeStore();
    store.getState().execute('x', setPose('p1', 5, 5));
    expect(Object.isFrozen(store.getState().doc)).toBe(true);
    expect(Object.isFrozen(store.getState().doc.placements.p2)).toBe(true);
  });

  it('an op without patches produces no step', () => {
    const store = makeStore();
    store.getState().execute('noop', () => {});
    store.getState().execute('same', (d) => {
      d.settings.floorColor = `${d.settings.floorColor}`;
    });
    expect(store.getState().docVersion).toBe(0);
    expect(store.getState().history.past).toEqual([]);
  });

  it('a DomainError produces no step and propagates', () => {
    const store = makeStore();
    expect(() => store.getState().execute('bad', moveWall('w1', 0, 0))).toThrow(DomainError);
    expect(store.getState().docVersion).toBe(0);
    expect(store.getState().doc).toBe(store.getState().doc);
    expect(store.getState().history.past).toEqual([]);
  });

  it('dev validation rejects an op that writes NaN and leaves the state unchanged', () => {
    const store = makeStore();
    const before = store.getState().doc;
    expect(() => store.getState().execute('Break', writeNaN)).toThrow(/"Break" produced an invalid document.*xCm/);
    expect(store.getState().doc).toBe(before);
    expect(store.getState().docVersion).toBe(0);
  });

  it('validate: true checks even when the build checks are off', () => {
    const store = makeStore();
    const env = import.meta.env as Record<string, unknown>;
    const dev = env.DEV;
    env.DEV = false;
    try {
      expect(() => store.getState().execute('x', writeNaN, { validate: false })).not.toThrow();
      const other = makeStore();
      expect(() => other.getState().execute('x', writeNaN, { validate: true })).toThrow(/invalid document/);
    } finally {
      env.DEV = dev;
    }
  });

  it('merges nudges with the same mergeKey into one step', () => {
    const store = makeStore();
    for (let i = 1; i <= 5; i++)
      store.getState().execute('Nudge', setPose('p1', 100 + i, 100), { mergeKey: 'nudge:p1' });
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().docVersion).toBe(5);
    store.getState().undo();
    expect(store.getState().doc.placements.p1?.xCm).toBe(100);
  });
});

describe('undo / redo', () => {
  it('walks back and forth and bumps docVersion each time', () => {
    const store = makeStore();
    const original = store.getState().doc;
    store.getState().execute('a', setPose('p1', 1, 1));
    store.getState().execute('b', moveWall('w1', 10, 10));
    const final = store.getState().doc;
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc).toEqual(original);
    expect(store.getState().docVersion).toBe(4);
    store.getState().redo();
    store.getState().redo();
    expect(store.getState().doc).toEqual(final);
    store.getState().redo(); // nothing left
    expect(store.getState().docVersion).toBe(6);
  });

  it('supports at least 100 steps', () => {
    const store = makeStore();
    for (let i = 0; i < 150; i++) store.getState().execute('s', setPose('p1', i, i));
    for (let i = 0; i < 150; i++) store.getState().undo();
    expect(store.getState().doc.placements.p1?.xCm).toBe(100);
  });

  it('cancels a running gesture first', () => {
    const store = makeStore();
    store.getState().execute('a', setPose('p1', 1, 1));
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move', subjectIds: ['p2'] });
    store.getState().updateGesture(setPose('p2', 9, 9));
    store.getState().undo();
    expect(store.getState().gesture).toBeNull();
    expect(store.getState().doc.placements.p2?.xCm).toBe(200);
    expect(store.getState().history.future).toHaveLength(1);
  });

  it('prunes selection, hover and overlay references that disappeared', () => {
    const store = makeStore();
    store.getState().execute('add', addPlacement(placement('p9', L1)));
    store.getState().setSelection({ kind: 'items', placementIds: ['p1', 'p9'] });
    store.getState().setHover({ kind: 'item', placementId: 'p9' });
    store.getState().undo();
    expect(store.getState().selection).toEqual({ kind: 'items', placementIds: ['p1'] });
    expect(store.getState().hover).toBeNull();

    store.getState().setSelection({ kind: 'structure', wallIds: ['w1', 'w2'], openingIds: ['o1'] });
    store.getState().setOverlay({ kind: 'opening-preview', wallId: 'w2', type: 'door', offsetCm: 10 });
    store.getState().setHover({ kind: 'wall', wallId: 'w2' });
    store.getState().execute('del', deleteWall('w2'));
    expect(store.getState().selection).toEqual({ kind: 'structure', wallIds: ['w1'], openingIds: ['o1'] });
    expect(store.getState().toolOverlay).toBeNull();
    expect(store.getState().hover).toBeNull();
    store.getState().execute('del', deleteWall('w1')); // takes o1 with it
    expect(store.getState().selection).toEqual({ kind: 'none' });
  });

  it('switches to the affected layout on undo and redo (R-05b)', () => {
    const store = makeStore();
    store.getState().setActiveLayout(L2);
    store.getState().execute('move in L2', setPose('p3', 1, 1));
    store.getState().setActiveLayout(L1);
    store.getState().undo();
    expect(store.getState().view.activeLayoutId).toBe(L2);
    store.getState().setActiveLayout(L1);
    store.getState().redo();
    expect(store.getState().view.activeLayoutId).toBe(L2);
  });

  it('falls back to a valid layout when the active one is deleted or its creation undone', () => {
    const store = makeStore();
    store.getState().execute('new', createLayout({ id: 'l3', name: 'L3', sortOrder: 2, createdAt: 'x' }));
    store.getState().setActiveLayout('l3');
    store.getState().undo();
    expect(store.getState().view.activeLayoutId).toBe(L1);
    store.getState().setActiveLayout(L2);
    store.getState().execute('del', deleteLayout(L2));
    expect(store.getState().view.activeLayoutId).toBe(L1);
    store.getState().undo(); // layout 2 is back and the step touched it, the active one (L1) did not
    expect(store.getState().view.activeLayoutId).toBe(L2);
  });
});

describe('recalibration scales the 3D camera (A§4.6)', () => {
  it('scales by k on the step, by 1/k on undo and k again on redo; the 2D camera is untouched', () => {
    const store = makeStore();
    store.getState().execute('Calibrate', setCalibration(200)); // first calibration: no k
    store.getState().setCamera3D({ position: [10, 8, 10], target: [2, 0, 3] });
    store.getState().setCamera2D({ cx: 5, cy: 6, zoom: 2 });
    store.getState().execute('Recalibrate', setCalibration(300)); // k = 1.5
    expect(store.getState().view.camera3D).toEqual({ position: [15, 12, 15], target: [3, 0, 4.5] });
    store.getState().undo();
    const undone = store.getState().view.camera3D;
    expect(undone?.position[0]).toBeCloseTo(10);
    expect(undone?.target[2]).toBeCloseTo(3);
    store.getState().redo();
    expect(store.getState().view.camera3D?.position[0]).toBeCloseTo(15);
    expect(store.getState().view.camera2D).toEqual({ cx: 5, cy: 6, zoom: 2 });
  });

  it('leaves a null camera and the first calibration alone', () => {
    const store = makeStore();
    store.getState().execute('Calibrate', setCalibration(200));
    store.getState().execute('Recalibrate', setCalibration(300));
    expect(store.getState().view.camera3D).toBeNull();
    const other = makeStore();
    other.getState().setCamera3D({ position: [1, 2, 3], target: [0, 0, 0] });
    other.getState().execute('Calibrate', setCalibration(200));
    expect(other.getState().view.camera3D?.position).toEqual([1, 2, 3]);
  });
});

describe('gestures', () => {
  it('begin / update / commit = exactly one step, committed from the committed doc', () => {
    const store = makeStore();
    const base = store.getState().doc;
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move item', subjectIds: ['p1'] });
    expect(store.getState().gesture?.preview).toBe(base);
    store.getState().updateGesture(setPose('p1', 150, 150));
    store.getState().updateGesture(setPose('p1', 160, 170)); // absolute, not incremental
    expect(store.getState().doc).toBe(base);
    expect(store.getState().history.past).toHaveLength(0);
    expect(store.getState().docVersion).toBe(0);
    store.getState().commitGesture();
    const s = store.getState();
    expect(s.gesture).toBeNull();
    expect(s.history.past.map((h) => h.label)).toEqual(['Move item']);
    expect(s.docVersion).toBe(1);
    expect(s.doc.placements.p1).toMatchObject({ xCm: 160, yCm: 170 });
  });

  it('cancel discards without a step', () => {
    const store = makeStore();
    store.getState().beginGesture({ kind: 'wall-endpoint', label: 'Move wall', subjectIds: ['w1'] });
    store.getState().updateGesture(moveWall('w1', 50, 50));
    store.getState().cancelGesture();
    expect(store.getState().gesture).toBeNull();
    expect(store.getState().history.past).toEqual([]);
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 300, y: 0 });
  });

  it('a commit without any update (or with a no-op) adds no step', () => {
    const store = makeStore();
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move', subjectIds: ['p1'] });
    store.getState().commitGesture();
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move', subjectIds: ['p1'] });
    store.getState().updateGesture(setPose('p1', 100, 100));
    store.getState().commitGesture();
    expect(store.getState().history.past).toEqual([]);
  });

  it('keeps the last valid preview when the op throws DomainError; commit uses the last valid op', () => {
    const store = makeStore();
    store.getState().beginGesture({ kind: 'wall-endpoint', label: 'Move wall', subjectIds: ['w1'] });
    store.getState().updateGesture(moveWall('w1', 100, 40));
    const valid = store.getState().gesture?.preview;
    store.getState().updateGesture(moveWall('w1', 0, 0)); // DEGENERATE_WALL
    expect(store.getState().gesture?.preview).toBe(valid);
    store.getState().commitGesture();
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 100, y: 40 });
  });

  it('lets other errors through and merges meta', () => {
    const store = makeStore();
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move', subjectIds: ['p1'] });
    expect(() =>
      store.getState().updateGesture(() => {
        throw new Error('bug');
      }),
    ).toThrow('bug');
    store.getState().updateGesture(setPose('p1', 1, 1), { sourceView: '3d' });
    store.getState().updateGesture(setPose('p1', 2, 2), { clearances: [] });
    expect(store.getState().gesture?.meta.sourceView).toBe('3d');
  });

  it('updateGesture without a gesture does nothing', () => {
    const store = makeStore();
    store.getState().updateGesture(setPose('p1', 1, 1));
    expect(store.getState().gesture).toBeNull();
  });

  it('a regular execute drops the (now stale) gesture', () => {
    const store = makeStore();
    store.getState().beginGesture({ kind: 'item-drag', label: 'Move', subjectIds: ['p1'] });
    store.getState().updateGesture(setPose('p1', 1, 1));
    store.getState().execute('Other', setFloorColor('#111111'));
    expect(store.getState().gesture).toBeNull();
  });

  /** Test-local ops standing in for the real ones, one per gesture kind (A§9.2: preview == commit). */
  const KINDS: { init: GestureInit; ops: ((d: ProjectDoc) => void)[] }[] = [
    {
      init: { kind: 'item-drag', label: 'Move item', subjectIds: ['p1', 'p2'] },
      ops: [
        setPose('p1', 10, 10),
        (d) => {
          setPose('p1', 20, 30)(d);
          setPose('p2', 40, 50)(d);
        },
      ],
    },
    {
      init: { kind: 'item-rotate', label: 'Rotate item', subjectIds: ['p1'] },
      ops: [setPose('p1', 100, 100, 33), setPose('p1', 100, 100, 90)],
    },
    {
      init: { kind: 'item-drop', label: 'Add item', subjectIds: ['p9'] },
      ops: [addPlacement(placement('p9', L1, 5, 5)), addPlacement(placement('p9', L1, 50, 60))],
    },
    {
      init: { kind: 'wall-endpoint', label: 'Move wall end', subjectIds: ['w1'] },
      ops: [moveWall('w1', 200, 20), moveWall('w1', 250, 90)],
    },
    {
      init: { kind: 'wall-body', label: 'Move wall', subjectIds: ['w1', 'w2'] },
      ops: [
        (d) => {
          moveWall('w1', 310, 5)(d);
          moveWall('w2', 300, 305)(d);
        },
      ],
    },
    {
      init: { kind: 'opening-move', label: 'Move opening', subjectIds: ['o1'] },
      ops: [moveOpening('o1', 120), moveOpening('o1', 150)],
    },
    {
      init: { kind: 'opening-resize', label: 'Resize opening', subjectIds: ['o1'] },
      ops: [moveOpening('o1', 100, 90), moveOpening('o1', 110, 100)],
    },
  ];

  for (const { init, ops } of KINDS) {
    it(`preview after the last update equals the committed doc: ${init.kind}`, () => {
      const store = makeStore();
      store.getState().beginGesture(init);
      for (const op of ops) store.getState().updateGesture(op);
      const preview = store.getState().gesture?.preview;
      expect(preview).not.toBe(store.getState().doc);
      store.getState().commitGesture();
      expect(store.getState().doc).toEqual(preview);
      expect(store.getState().history.past).toHaveLength(1);
      store.getState().undo();
      expect(store.getState().doc).toEqual(baseDoc());
    });
  }
});

describe('session and view actions', () => {
  it('toasts carry the default 6 s ttl, persistent ones stay, and expire on a timer', async () => {
    const store = makeStore();
    const a = store.getState().pushToast({ kind: 'info', text: 'a', ttlMs: 10 });
    const b = store.getState().pushToast({ kind: 'error', text: 'b', ttlMs: 0 });
    const c = store.getState().pushToast({ kind: 'info', text: 'c' });
    expect(store.getState().toasts.map((t) => [t.id, t.ttlMs])).toEqual([
      [a, 10],
      [b, 0],
      [c, 6000],
    ]);
    await new Promise((r) => setTimeout(r, 30));
    expect(store.getState().toasts.map((t) => t.id)).toEqual([b, c]);
    store.getState().dismissToast(b);
    store.getState().dismissToast('missing');
    expect(store.getState().toasts.map((t) => t.id)).toEqual([c]);
  });

  it('switching step clears the selection and a tool the step does not offer', () => {
    const store = makeStore();
    store.getState().setStep('setup');
    store.getState().setSelection({ kind: 'structure', wallIds: ['w1'], openingIds: [] });
    store.getState().execute('cal', setCalibration(200));
    store.getState().setTool('wall');
    store.getState().setStep('furnish');
    expect(store.getState().selection).toEqual({ kind: 'none' });
    expect(store.getState().tool).toBe('select');
    store.getState().setTool('measure');
    store.getState().setStep('setup');
    expect(store.getState().tool).toBe('measure');
  });

  it('setActiveLayout clears an item selection; no-op view updates do not notify', () => {
    const store = makeStore();
    store.getState().setSelection({ kind: 'items', placementIds: ['p1'] });
    let notified = 0;
    store.subscribe(
      (s) => s.view,
      () => {
        notified += 1;
      },
    );
    store.getState().setActiveLayout(L2);
    expect(store.getState().selection).toEqual({ kind: 'none' });
    store.getState().setActiveLayout(L2);
    store.getState().setViewMode('2d');
    store.getState().setCamera2D(null);
    expect(notified).toBe(1);
  });

  it('normalizes a stale activeLayoutId on creation', () => {
    const store = makeStore(baseDoc(), { activeLayoutId: 'gone' });
    expect(store.getState().view.activeLayoutId).toBe(L1);
  });

  it('modifiers and hover skip equal updates', () => {
    const store = makeStore();
    let n = 0;
    store.subscribe(() => {
      n += 1;
    });
    store.getState().setModifiers({ alt: true });
    store.getState().setModifiers({ alt: true });
    store.getState().setHover({ kind: 'wall', wallId: 'w1' });
    store.getState().setHover({ kind: 'wall', wallId: 'w1' });
    expect(n).toBe(2);
  });

  it('addModelAssets extends the map', () => {
    const store = makeStore();
    store.getState().addModelAssets([{ id: 'm1' } as never]);
    expect(Object.keys(store.getState().modelAssets)).toEqual(['m1']);
  });
});
