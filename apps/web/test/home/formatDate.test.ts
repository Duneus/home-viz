import { describe, expect, it } from 'vitest';
import { formatEdited } from '../../src/home/formatDate';

const now = new Date(2026, 11, 12, 15, 30, 0); // 12 Dec 2026, local time

const at = (offsetMs: number) => new Date(now.getTime() - offsetMs).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;

describe('formatEdited', () => {
  it('uses relative text for the last hour', () => {
    expect(formatEdited(at(10_000), now, 'en-GB')).toBe('Edited just now');
    expect(formatEdited(at(MIN), now, 'en-GB')).toBe('Edited 1 minute ago');
    expect(formatEdited(at(5 * MIN + 1), now, 'en-GB')).toBe('Edited 5 minutes ago');
  });

  it('treats a timestamp slightly in the future (clock skew) as just now', () => {
    expect(formatEdited(at(-30_000), now, 'en-GB')).toBe('Edited just now');
  });

  it('says today / yesterday with the time of day, otherwise the date', () => {
    expect(formatEdited(new Date(2026, 11, 12, 9, 5).toISOString(), now, 'en-GB')).toBe('Edited today, 09:05');
    expect(formatEdited(new Date(2026, 11, 11, 23, 50).toISOString(), now, 'en-GB')).toBe('Edited yesterday, 23:50');
    expect(formatEdited(new Date(2026, 11, 3, 12, 0).toISOString(), now, 'en-GB')).toBe('Edited 3 Dec 2026');
    expect(formatEdited(at(2 * HOUR), now, 'en-GB')).toBe('Edited today, 13:30');
  });

  it('survives an unparseable date', () => {
    expect(formatEdited('not a date', now)).toBe('Edited recently');
  });
});
