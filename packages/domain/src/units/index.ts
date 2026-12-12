const NUMBER = '[0-9]+(?:[.,][0-9]+)?|[.,][0-9]+';
const LENGTH_RE = new RegExp(`^(${NUMBER})\\s*(cm|m)?$`, 'i');

/** '160' | '160cm' | '1.6m' | '1,6 m' -> 160; anything else -> null. Plain numbers are cm (plan §2). */
export function parseLengthCm(input: string): number | null {
  const match = LENGTH_RE.exec(input.trim());
  if (!match) return null;
  const value = Number((match[1] ?? '').replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const cm = match[2]?.toLowerCase() === 'm' ? value * 100 : value;
  return Math.round(cm * 1e6) / 1e6;
}

/** '160' | '160.4' */
export function formatCm(v: number, decimals: 0 | 1 = 0): string {
  return v.toFixed(decimals);
}

/** '1.60 m' */
export function formatM(v: number): string {
  return `${(v / 100).toFixed(2)} m`;
}
