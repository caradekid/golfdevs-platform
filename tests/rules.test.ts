import { describe, expect, it } from 'vitest';
import { bookingCents, findRule, type Booked, type PriceRule } from '@/lib/pricing';
import { zonedToUtc } from '@/lib/time';

describe('times', () => {
  it("respects the venue's time zone and the clock change", () => {
    expect(zonedToUtc('2027-01-15', 600, 'Europe/Madrid').toISOString()).toBe('2027-01-15T09:00:00.000Z');
    expect(zonedToUtc('2027-07-15', 600, 'Europe/Madrid').toISOString()).toBe('2027-07-15T08:00:00.000Z');
    expect(zonedToUtc('2027-01-15', 600, 'Atlantic/Canary').toISOString()).toBe('2027-01-15T10:00:00.000Z');
    // 28 March 2027: the clocks go forward at 2:00
    expect(zonedToUtc('2027-03-28', 600, 'Europe/Madrid').toISOString()).toBe('2027-03-28T08:00:00.000Z');
  });
});

describe('prices', () => {
  const rule = (over: Partial<PriceRule> = {}): PriceRule =>
    ({ resourceId: 's', weekdays: null, fromMin: 0, toMin: 1440, centsPerSlot: 1000, durations: null, groups: null, ...over });
  const for_ = (players: number, perPlayer = false): Booked => ({ slotMinutes: 30, players, perPlayer });
  const table = (rules: (PriceRule | null)[], players = 1) => bookingCents(rules, for_(players));
  const times = (r: PriceRule, n: number) => Array<PriceRule>(n).fill(r);

  const duration = rule({ centsPerSlot: null, durations: [{ minutes: 30, cents: 2000 }, { minutes: 60, cents: 3500 }, { minutes: 90, cents: 5000 }] });
  const groups = rule({ centsPerSlot: null, groups: [{ players: 1, cents: 3500 }, { players: 2, cents: 2350 }, { players: 3, cents: 2000 }] });
  const both = rule({
    centsPerSlot: null, durations: [{ minutes: 30, cents: 2000 }, { minutes: 60, cents: 3500 }],
    groups: [{ players: 2, cents: 2350 }, { players: 3, cents: 2000 }, { players: 4, cents: 1750 }],
  });

  it('a rule for a specific day beats the general one', () => {
    const rules = [rule(), rule({ weekdays: [6], centsPerSlot: 2000 })];
    expect(findRule(rules, 's', 6, 600)?.centsPerSlot).toBe(2000);
    expect(findRule(rules, 's', 1, 600)?.centsPerSlot).toBe(1000);
    expect(findRule(rules, 'other', 1, 600)).toBeNull();
  });

  it('a fixed price adds up slots, per head if the simulator charges that way', () => {
    expect(bookingCents(times(rule(), 3), for_(2))).toBe(3000);
    expect(bookingCents(times(rule(), 3), for_(2, true))).toBe(6000);
  });

  it('by duration: cheaper the longer you play, and beyond the table the cheapest combination', () => {
    expect([1, 2, 3, 4].map((n) => table(times(duration, n)))).toEqual([2000, 3500, 5000, 7000]);
    // Without a player table it is the simulator's price, however many play
    expect(bookingCents(times(duration, 2), for_(4, true))).toBe(3500);
  });

  it('by players: price per person per hour, and the last one covers bigger groups', () => {
    expect([1, 2, 3, 4].map((n) => table(times(groups, 2), n))).toEqual([3500, 4700, 6000, 8000]);
    expect(table([groups], 2)).toBe(2350);
  });

  it('both at once: duration pricing is for solo players', () => {
    expect([1, 2, 3, 4].map((n) => table(times(both, 2), n))).toEqual([3500, 4700, 6000, 7000]);
    expect(table([both], 2)).toBe(1175 * 2);
  });

  it('straddling two bands, each one charges its share', () => {
    const peak = rule({ centsPerSlot: null, durations: [{ minutes: 30, cents: 2500 }, { minutes: 60, cents: 4000 }] });
    const valley = rule({ centsPerSlot: null, durations: [{ minutes: 30, cents: 1800 }, { minutes: 60, cents: 3000 }] });
    expect(table([valley, peak])).toBe(3500);
    expect(table([valley, null])).toBeNull();
  });
});
