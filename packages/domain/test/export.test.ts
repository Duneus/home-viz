import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeWallGeometry,
  exportFileName,
  foldDiacritics,
  itemsCsv,
  legendNumbering,
  type Placement,
  planExportBounds,
  slugify,
  type Warning,
  warningsByPlacement,
} from '../src';
import { fixtureDoc } from '../src/testing';
import { item } from './arrange.support';
import { FC_RUNS } from './support';

/** Minimal RFC 4180 parser (the reference for the round-trip tests). Expects every record to end with CRLF. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cur);
      cur = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
      i++;
    } else cur += c;
  }
  if (cur !== '' || row.length > 0 || quoted) throw new Error('CSV does not end with CRLF');
  return rows;
}

const HEADER = [
  'layout',
  '#',
  'name',
  'type',
  'source',
  'width_cm',
  'depth_cm',
  'height_cm',
  'elevation_cm',
  'x_cm',
  'y_cm',
  'rotation_deg',
  'color',
  'warnings',
  'notes',
];

describe('legendNumbering', () => {
  it('ranks by sortIndex (ties by id), 1-based', () => {
    const m = legendNumbering([
      item('c', 0, 0, 10, 10, { sortIndex: 5 }),
      item('b', 0, 0, 10, 10, { sortIndex: 1 }),
      item('a', 0, 0, 10, 10, { sortIndex: 5 }),
    ]);
    expect([...m.entries()].sort((x, y) => x[1] - y[1])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 3],
    ]);
  });
});

describe('itemsCsv (R-65)', () => {
  it('empty layout: BOM, header, CRLF', () => {
    const csv = itemsCsv({ layoutName: 'L', placements: [], warnings: new Map() });
    expect(csv).toBe(`﻿${HEADER.join(',')}\r\n`);
  });

  it('writes one row per placement in # order with the R-65 columns', () => {
    const sofa: Placement = {
      ...item('p1', 123.456, 78, 200, 90.5, {
        sortIndex: 2,
        name: 'Sofa',
        kind: 'catalog',
        heightCm: 80,
        rotationDeg: 90,
      }),
      catalogType: 'sofa',
      notes: 'grey',
    };
    const model: Placement = {
      ...item('p2', 10, 20, 50, 50, { sortIndex: 1, kind: 'model' }),
      modelAssetId: 'asset-1',
    };
    const csv = itemsCsv({
      layoutName: 'Layout A',
      placements: [sofa, model],
      warnings: new Map(),
      assetNames: new Map([['asset-1', 'chair.glb']]),
    });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv).not.toMatch(/[^\r]\n/);
    const rows = parseCsv(csv.slice(1));
    expect(rows[0]).toEqual(HEADER);
    expect(rows[1]).toEqual([
      'Layout A',
      '1',
      'p2',
      'chair.glb',
      'model',
      '50',
      '50',
      '50',
      '0',
      '10',
      '20',
      '0',
      '#aabbcc',
      '',
      '',
    ]);
    expect(rows[2]).toEqual([
      'Layout A',
      '2',
      'Sofa',
      'sofa',
      'catalog',
      '200',
      '90.5',
      '80',
      '0',
      '123.46',
      '78',
      '90',
      '#aabbcc',
      '',
      'grey',
    ]);
  });

  it('describes warnings, with numbers matching the legend', () => {
    const a = item('a', 0, 0, 100, 100, { sortIndex: 0, name: 'Bed' });
    const b = item('b', 50, 0, 100, 100, { sortIndex: 1, name: 'Desk' });
    const ws: Warning[] = [
      { kind: 'item-item', placementId: 'a', otherId: 'b', depthCm: 50 },
      { kind: 'item-wall', placementId: 'a', otherId: 'w1', depthCm: 2 },
      { kind: 'blocks-door', placementId: 'b', otherId: 'o', depthCm: 2 },
    ];
    const rows = parseCsv(
      itemsCsv({ layoutName: 'L', placements: [a, b], warnings: warningsByPlacement(ws) }).slice(1),
    );
    expect(rows[1]?.[13]).toBe('overlaps #2 Desk; overlaps wall');
    expect(rows[2]?.[13]).toBe('overlaps #1 Bed; blocks door');
  });

  it('quotes commas, quotes, CR and LF; plain fields stay unquoted', () => {
    const p = item('p', 0, 0, 10, 10, { name: 'a,b "c"\nd\r\ne' });
    const csv = itemsCsv({ layoutName: 'Plain', placements: [p], warnings: new Map() });
    expect(csv).toContain('"a,b ""c""\nd\r\ne"');
    expect(csv).toContain('Plain,1,');
    expect(parseCsv(csv.slice(1))[1]?.[2]).toBe('a,b "c"\nd\r\ne');
  });

  it('property: parse(csv) preserves layout, name and notes (commas, quotes, newlines, unicode)', () => {
    const text = fc.string({
      unit: fc.oneof(
        fc.constantFrom(',', '"', '\n', '\r', ' ', 'ł', 'é', '日', '🛋', ';', "'"),
        fc.string({ minLength: 1, maxLength: 1 }),
      ),
      maxLength: 30,
    });
    fc.assert(
      fc.property(text, text, text, (layout, name, notes) => {
        const p = { ...item('p', 1, 2, 30, 40, { name }), notes };
        const rows = parseCsv(itemsCsv({ layoutName: layout, placements: [p], warnings: new Map() }).slice(1));
        expect(rows).toHaveLength(2);
        expect(rows[1]?.length).toBe(HEADER.length);
        expect(rows[1]?.[0]).toBe(layout);
        expect(rows[1]?.[2]).toBe(name);
        expect(rows[1]?.[14]).toBe(notes);
      }),
      { numRuns: FC_RUNS },
    );
  });
});

describe('slugify / exportFileName (R-66)', () => {
  it('slugifies', () => {
    expect(slugify('My Flat (v2)')).toBe('my-flat-v2');
    expect(slugify('  Łódź — Żółć  ')).toBe('lodz-zolc');
    expect(slugify('Café Müller/Bar')).toBe('cafe-muller-bar');
    expect(slugify('日本 plan')).toBe('日本-plan');
    expect(slugify('---')).toBe('');
    expect(slugify('a'.repeat(100))).toHaveLength(60);
    expect(slugify(`${'x'.repeat(59)} yy`)).toBe('x'.repeat(59));
  });

  it('builds <project>-<layout>-<kind>-YYYYMMDD.<ext>', () => {
    const d = new Date(2026, 0, 5, 23, 59);
    expect(exportFileName('My Flat', 'Option B', '2d', d)).toBe('my-flat-option-b-2d-20260105.png');
    expect(exportFileName('My Flat', 'Option B', '3d', d)).toBe('my-flat-option-b-3d-20260105.png');
    expect(exportFileName('My Flat', 'Option B', 'items', new Date(2026, 11, 31))).toBe(
      'my-flat-option-b-items-20261231.csv',
    );
    expect(exportFileName('???', '', 'items', d)).toBe('project-layout-items-20260105.csv');
    expect(exportFileName('My Flat', 'Option B', 'obj', d)).toBe('my-flat-option-b-obj-20260105.zip');
  });

  it('folds diacritics and keeps the case', () => {
    expect(foldDiacritics('Łódź Żółć Café')).toBe('Lodz Zolc Cafe');
    expect(foldDiacritics('Øl ß æ')).toBe('Ol ss ae');
    expect(foldDiacritics('日本')).toBe('日本');
  });

  it('property: always a safe file name', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 80 }), fc.string({ maxLength: 80 }), (a, b) => {
        const name = exportFileName(a, b, 'items', new Date(2026, 5, 1));
        expect(name).toMatch(/^[\p{L}\p{N}-]+-items-20260601\.csv$/u);
        expect(name).not.toMatch(/--/);
      }),
      { numRuns: FC_RUNS },
    );
  });
});

describe('planExportBounds (R-63)', () => {
  const room = fixtureDoc.lRoom(); // outlines span -6..406 x -6..306
  const geo = computeWallGeometry(room.walls, room.openings);

  it('walls plus 50 cm', () => {
    const b = planExportBounds(geo, [], null);
    expect(b.min).toEqual({ x: -56, y: -56 });
    expect(b.max).toEqual({ x: 456, y: 356 });
  });

  it('grows to include items outside the walls (rotated footprint)', () => {
    const b = planExportBounds(geo, [item('i', 500, 100, 100, 100, { rotationDeg: 45 })], null);
    expect(b.max.x).toBeCloseTo(500 + 50 * Math.SQRT2 + 50, 9);
    expect(b.min).toEqual({ x: -56, y: -56 });
  });

  it('with no walls: the whole plan raster, else the items, else a square at the origin', () => {
    const none = computeWallGeometry({}, {});
    expect(planExportBounds(none, [], { widthCm: 800, heightCm: 600 })).toEqual({
      min: { x: -50, y: -50 },
      max: { x: 850, y: 650 },
    });
    expect(planExportBounds(none, [item('i', 100, 100, 20, 40)], null)).toEqual({
      min: { x: 40, y: 30 },
      max: { x: 160, y: 170 },
    });
    expect(planExportBounds(none, [], null)).toEqual({ min: { x: -50, y: -50 }, max: { x: 50, y: 50 } });
    // the raster is ignored when walls exist
    expect(planExportBounds(geo, [], { widthCm: 9000, heightCm: 9000 }).max).toEqual({ x: 456, y: 356 });
  });
});
