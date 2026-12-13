const MAX_SLUG_LENGTH = 60;

/** Latin letters that do not decompose under NFKD. */
const TRANSLITERATE: Record<string, string> = {
  ł: 'l',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ħ: 'h',
  ı: 'i',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
};

/** Decomposes accented letters and drops the marks, and transliterates the Latin letters that do not decompose. */
export function foldDiacritics(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[łøđðħıßæœþŁØĐÐĦÆŒÞ]/g, (c) => {
      const lower = c.toLowerCase();
      const plain = TRANSLITERATE[lower] ?? c;
      return c === lower ? plain : plain.charAt(0).toUpperCase() + plain.slice(1);
    });
}

/**
 * File-name-safe slug: lower case, diacritics removed, every run of characters other than letters and digits
 * (any script) becomes one '-', no leading or trailing '-', at most 60 characters. Can return ''.
 */
export function slugify(s: string): string {
  const base = foldDiacritics(s.toLowerCase());
  const slug = base.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return slug.length > MAX_SLUG_LENGTH ? slug.slice(0, MAX_SLUG_LENGTH).replace(/-+$/, '') : slug;
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

export type ExportKind = '2d' | '3d' | 'items' | 'obj';

const EXPORT_EXTENSION: Record<ExportKind, string> = { '2d': 'png', '3d': 'png', items: 'csv', obj: 'zip' };

/**
 * R-66: `<project>-<layout>-2d|3d|items|obj-YYYYMMDD.<png|csv|zip>` (the 3D model is a zip of OBJ, MTL and textures). The date uses the LOCAL calendar day of `date`.
 * An empty slug falls back to 'project' / 'layout'.
 */
export function exportFileName(project: string, layout: string, kind: ExportKind, date: Date): string {
  const day = `${pad(date.getFullYear(), 4)}${pad(date.getMonth() + 1, 2)}${pad(date.getDate(), 2)}`;
  return `${slugify(project) || 'project'}-${slugify(layout) || 'layout'}-${kind}-${day}.${EXPORT_EXTENSION[kind]}`;
}
