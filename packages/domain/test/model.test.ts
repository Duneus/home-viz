import { describe, expect, it } from 'vitest';
import {
  createDefaultDoc,
  DEFAULT_SETTINGS,
  DOC_SCHEMA_VERSION,
  DomainError,
  inRange,
  migrateDoc,
  notImplemented,
  OPENING_DEFAULTS,
  WALL_THICKNESS_RANGE,
} from '../src';

const ARGS = { layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' };

describe('createDefaultDoc', () => {
  it('has exactly one layout and nothing else', () => {
    const doc = createDefaultDoc(ARGS);
    expect(Object.keys(doc.layouts)).toEqual(['layout-1']);
    expect(doc.layouts['layout-1']).toMatchObject({ name: 'Layout 1', sortOrder: 0, createdAt: ARGS.createdAt });
    expect(doc.walls).toEqual({});
    expect(doc.openings).toEqual({});
    expect(doc.placements).toEqual({});
    expect(doc.calibration).toBeNull();
    expect(doc.schemaVersion).toBe(DOC_SCHEMA_VERSION);
  });

  it('uses a custom layout name and does not share settings with the defaults', () => {
    const doc = createDefaultDoc({ ...ARGS, layoutName: 'Sofa by window' });
    expect(doc.layouts['layout-1']?.name).toBe('Sofa by window');
    expect(doc.settings).toEqual(DEFAULT_SETTINGS);
    expect(doc.settings).not.toBe(DEFAULT_SETTINGS);
  });
});

describe('migrateDoc', () => {
  it('is the identity for v1', () => {
    const doc = createDefaultDoc(ARGS);
    expect(migrateDoc(structuredClone(doc))).toEqual(doc);
  });

  it('rejects newer versions with DOC_TOO_NEW', () => {
    const raw = { ...createDefaultDoc(ARGS), schemaVersion: 2 };
    expect(() => migrateDoc(raw)).toThrowError(DomainError);
    try {
      migrateDoc(raw);
    } catch (e) {
      expect((e as DomainError).code).toBe('DOC_TOO_NEW');
    }
  });

  it.each([null, 42, 'x', [], {}, { schemaVersion: 'one' }, { schemaVersion: 0 }, { schemaVersion: 1.5 }])(
    'rejects malformed input %j with INVALID_ARGUMENT',
    (raw) => {
      expect(() => migrateDoc(raw)).toThrowError(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
    },
  );
});

describe('constants and helpers', () => {
  it('opening defaults match the plan', () => {
    expect(OPENING_DEFAULTS.door).toEqual({ widthCm: 80, heightCm: 205, sillCm: 0 });
    expect(OPENING_DEFAULTS.window).toEqual({ widthCm: 120, heightCm: 120, sillCm: 90 });
    expect(OPENING_DEFAULTS.passage).toEqual({ widthCm: 90, heightCm: 205, sillCm: 0 });
  });

  it('inRange is inclusive', () => {
    expect(inRange(2, WALL_THICKNESS_RANGE)).toBe(true);
    expect(inRange(100, WALL_THICKNESS_RANGE)).toBe(true);
    expect(inRange(1.99, WALL_THICKNESS_RANGE)).toBe(false);
  });

  it('notImplemented names the function and the work package', () => {
    expect(() => notImplemented('computeWallGeometry', 'WP-01')).toThrowError(
      'not implemented: computeWallGeometry (WP-01)',
    );
  });
});
