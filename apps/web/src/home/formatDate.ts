const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * "Edited just now" / "Edited 5 minutes ago" / "Edited today, 14:03" / "Edited yesterday, 09:10" / "Edited 3 Dec 2026".
 * `now` and `locale` are injectable for tests; the app passes neither.
 */
export function formatEdited(iso: string, now: Date = new Date(), locale?: string): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 'Edited recently';
  const diff = now.getTime() - then.getTime();
  const time = then.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  if (diff < MINUTE) return 'Edited just now'; // also covers small clock skew (future timestamps)
  if (diff < HOUR) {
    const minutes = Math.floor(diff / MINUTE);
    return `Edited ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  }
  const dayDelta = Math.round((startOfDay(now) - startOfDay(then)) / (24 * HOUR));
  if (dayDelta === 0) return `Edited today, ${time}`;
  if (dayDelta === 1) return `Edited yesterday, ${time}`;
  return `Edited ${then.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** Full date and time for a tooltip. */
export function formatFull(iso: string, locale?: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' });
}
