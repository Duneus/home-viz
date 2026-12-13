import { foldDiacritics } from '@hvm/domain';

/**
 * An OBJ/MTL identifier that every importer accepts: ASCII letters, digits and underscores, no spaces or other special
 * characters, never empty ("Sofa (grey)" -> "Sofa_grey"). Accents are folded ("Łóżko" -> "Lozko"); letters of other
 * scripts have no ASCII form and read as separators.
 */
export function sanitizeName(raw: string, fallback = 'Item'): string {
  const name = foldDiacritics(raw)
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return name || fallback;
}

/** Hands out unique names: a repeat gets `_2`, `_3`, ... (case-insensitive, as macOS and Windows file systems are). */
export class UniqueNames {
  private readonly taken = new Set<string>();

  /** Reserves `name` as it is when free, else the first free `name_N`. */
  claim(name: string): string {
    let candidate = name;
    for (let n = 2; this.taken.has(candidate.toLowerCase()); n++) candidate = `${name}_${n}`;
    this.taken.add(candidate.toLowerCase());
    return candidate;
  }
}
