import type { Warning } from '../arrange/collisions';
import type { Id, Placement } from '../model/types';

const BOM = '﻿';
const EOL = '\r\n';
export const CSV_HEADER = [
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
] as const;

/** 1-based rank by `sortIndex` (ties by id). Shared by the CSV `#` column and the 2D legend. */
export function legendNumbering(placements: readonly Placement[]): Map<Id, number> {
  const map = new Map<Id, number>();
  for (const [index, p] of sortedPlacements(placements).entries()) map.set(p.id, index + 1);
  return map;
}

function sortedPlacements(placements: readonly Placement[]): Placement[] {
  return [...placements].sort((a, b) => a.sortIndex - b.sortIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** RFC 4180: quote a field containing a quote, comma, CR or LF; double embedded quotes. */
function field(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** At most 2 decimals, no trailing zeros, never '-0'. */
function num(n: number): string {
  const r = Math.round(n * 100) / 100;
  return String(r === 0 ? 0 : r);
}

function typeLabel(p: Placement, assetNames: ReadonlyMap<Id, string> | undefined): string {
  if (p.kind === 'catalog') return p.catalogType ?? 'catalog';
  if (p.kind === 'box') return 'box';
  return (p.modelAssetId !== null ? assetNames?.get(p.modelAssetId) : undefined) ?? 'model';
}

function describeWarning(w: Warning, byId: ReadonlyMap<Id, Placement>, numbers: ReadonlyMap<Id, number>): string {
  if (w.kind === 'item-wall') return 'overlaps wall';
  if (w.kind === 'blocks-door') return 'blocks door';
  const other = byId.get(w.otherId);
  const rank = numbers.get(w.otherId);
  return other && rank !== undefined ? `overlaps #${rank} ${other.name}` : 'overlaps item';
}

/**
 * R-65 CSV of one layout: UTF-8 BOM, CRLF after every record (header included), RFC 4180 quoting. Rows are in `#`
 * order. `type` is the catalog type, 'box', or the model asset's name (`assetNames`, else 'model'). `warnings` joins
 * the warnings of the placement with '; ' (item-item ones read "overlaps #N name").
 */
export function itemsCsv(args: {
  layoutName: string;
  placements: readonly Placement[];
  warnings: ReadonlyMap<Id, Warning[]>;
  assetNames?: ReadonlyMap<Id, string>;
}): string {
  const numbers = legendNumbering(args.placements);
  const byId = new Map(args.placements.map((p) => [p.id, p] as const));
  const rows: string[][] = [[...CSV_HEADER]];
  for (const p of sortedPlacements(args.placements)) {
    const warnings = (args.warnings.get(p.id) ?? []).map((w) => describeWarning(w, byId, numbers)).join('; ');
    rows.push([
      args.layoutName,
      String(numbers.get(p.id)),
      p.name,
      typeLabel(p, args.assetNames),
      p.kind,
      num(p.widthCm),
      num(p.depthCm),
      num(p.heightCm),
      num(p.elevationCm),
      num(p.xCm),
      num(p.yCm),
      num(p.rotationDeg),
      p.color,
      warnings,
      p.notes,
    ]);
  }
  return BOM + rows.map((r) => r.map(field).join(',') + EOL).join('');
}
