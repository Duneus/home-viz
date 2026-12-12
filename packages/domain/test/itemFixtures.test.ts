import { ProjectDocSchema } from '@hvm/shared';
import { describe, expect, it } from 'vitest';
import { CATALOG, createDefaultDoc } from '../src';
import { fixtureDoc } from '../src/testing';
import { withPlacements } from '../src/testing/items';

const base = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });

describe('withPlacements', () => {
  it('adds n schema-valid placements to the first layout, one of each catalog type first', () => {
    const doc = withPlacements(base, { count: 30 });
    expect(() => ProjectDocSchema.parse(doc)).not.toThrow();
    const placements = Object.values(doc.placements).sort((a, b) => a.sortIndex - b.sortIndex);
    expect(placements).toHaveLength(30);
    expect(placements.slice(0, CATALOG.length).map((p) => p.catalogType)).toEqual(CATALOG.map((e) => e.type));
    expect(placements.every((p) => p.layoutId === 'layout-1')).toBe(true);
    expect(placements.some((p) => p.kind === 'box')).toBe(true);
    expect(Object.keys(base.placements)).toHaveLength(0);
  });

  it('is deterministic', () => {
    expect(withPlacements(base, { count: 25 })).toEqual(withPlacements(base, { count: 25 }));
  });

  it('with fewer than 19 placements uses a prefix of the catalog', () => {
    const doc = withPlacements(base, { count: 5 });
    expect(Object.values(doc.placements).map((p) => p.catalogType)).toEqual(CATALOG.slice(0, 5).map((e) => e.type));
  });
});

describe('fixtureDoc.n01', () => {
  const doc = fixtureDoc.n01();

  it('has 150 walls, 200 placements of which 20 are models, and is schema-valid', () => {
    expect(Object.keys(doc.walls)).toHaveLength(150);
    const placements = Object.values(doc.placements);
    expect(placements).toHaveLength(200);
    expect(placements.filter((p) => p.kind === 'model')).toHaveLength(20);
    expect(placements.filter((p) => p.kind === 'catalog').length).toBeGreaterThan(100);
    expect(() => ProjectDocSchema.parse(doc)).not.toThrow();
  });

  it('model placements lock proportions and reference a handful of assets', () => {
    const models = Object.values(doc.placements).filter((p) => p.kind === 'model');
    expect(models.every((p) => p.lockProportions && p.modelAssetId !== null)).toBe(true);
    expect(new Set(models.map((p) => p.modelAssetId)).size).toBe(5);
  });

  it('is deterministic and every call returns an independent document', () => {
    const again = fixtureDoc.n01();
    expect(again).toEqual(doc);
    expect(again).not.toBe(doc);
    expect(again.walls).not.toBe(doc.walls);
  });
});

describe('fixtureDoc.furnished', () => {
  // The apartment base is WP-01's fixture; until it lands `furnished` cannot be built (stub throws).
  const apartmentReady = (() => {
    try {
      fixtureDoc.apartment();
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!apartmentReady)('is the apartment plus n placements incl. every catalog type', () => {
    const doc = fixtureDoc.furnished(25);
    expect(Object.keys(doc.placements)).toHaveLength(25);
    expect(
      new Set(
        Object.values(doc.placements)
          .map((p) => p.catalogType)
          .filter(Boolean),
      ).size,
    ).toBe(19);
    expect(Object.keys(doc.walls).length).toBeGreaterThan(0);
    expect(() => ProjectDocSchema.parse(doc)).not.toThrow();
  });
});
