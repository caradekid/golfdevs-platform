import { afterEach, describe, expect, it, vi } from 'vitest';
import { calendarUrl, icsFile, validSignature } from '@/lib/calendar';

afterEach(() => vi.unstubAllEnvs());

describe('add to calendar', () => {
  it('the link carries a signature that only works for its booking', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'a-test-secret');
    vi.stubEnv('BETTER_AUTH_URL', 'https://sample.test');
    const key = new URL(calendarUrl({ slug: 'norte' }, 'one')).searchParams.get('k')!;
    expect(validSignature('one', key)).toBe(true);
    expect(validSignature('two', key)).toBe(false);
    expect(validSignature('one', '')).toBe(false);
  });

  it('writes the times in UTC and escapes the text', () => {
    const file = icsFile({ id: 'x', title: 'Golf at Tee, Co; Ltd', place: 'Sim 1', startsAt: new Date('2027-06-09T10:00:00Z'), endsAt: new Date('2027-06-09T10:30:00Z') });
    expect(file).toContain('DTSTART:20270609T100000Z\r\nDTEND:20270609T103000Z');
    expect(file).toContain('SUMMARY:Golf at Tee\\, Co\\; Ltd');
  });
});
