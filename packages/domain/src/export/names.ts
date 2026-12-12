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

/**
 * File-name-safe slug: lower case, diacritics removed, every run of characters other than letters and digits
 * (any script) becomes one '-', no leading or trailing '-', at most 60 characters. Can return ''.
 */
export function slugify(s: string): string {
  const base = s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[łøđðħıßæœþ]/g, (c) => TRANSLITERATE[c] ?? c);
  const slug = base.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return slug.length > MAX_SLUG_LENGTH ? slug.slice(0, MAX_SLUG_LENGTH).replace(/-+$/, '') : slug;
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/**
 * R-66: `<project>-<layout>-2d|3d|items-YYYYMMDD.<png|csv>`. The date uses the LOCAL calendar day of `date`.
 * An empty slug falls back to 'project' / 'layout'.
 */
export function exportFileName(project: string, layout: string, kind: '2d' | '3d' | 'items', date: Date): string {
  const day = `${pad(date.getFullYear(), 4)}${pad(date.getMonth() + 1, 2)}${pad(date.getDate(), 2)}`;
  const ext = kind === 'items' ? 'csv' : 'png';
  return `${slugify(project) || 'project'}-${slugify(layout) || 'layout'}-${kind}-${day}.${ext}`;
}
