import { eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { book, myBookings, type Venue } from '@/lib/bookings';
import { addPrice, removePrice, settings } from '@/lib/staff';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z');
const day = '2027-06-09';
let v: Venue;
let sim: string;
const ids = { boss: 'tf-boss', player: 'tf-player' };

async function clean() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-rates'));
  if (old) {
    for (const table of [auditLog, booking, venueMember, openingHours, priceRule, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@rates.test'));
}

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-rates', name: 'Rates', timezone: 'Europe/Madrid', slotMinutes: 30 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(user).values(Object.values(ids).map((id) => ({ id, name: id, email: `${id}@rates.test` })));
  await a().insert(venueMember).values({ venueId: v.id, userId: ids.boss, role: 'owner' });
});
afterAll(async () => {
  await a().delete(booking).where(inArray(booking.userId, Object.values(ids)));
  await clean();
  await admin.end();
  await pool.end();
});

const base = () => ({ resourceId: sim, weekdays: [], fromMin: 0, toMin: 1440 });
const durations = [{ minutes: 30, cents: 2000 }, { minutes: 60, cents: 3500 }, { minutes: 90, cents: 5000 }];
const groups = [{ players: 2, cents: 2350 }, { players: 3, cents: 2000 }];
const req = (startMin: number, slots: number, players = 1) => ({ resourceId: sim, day, startMin, slots, players });

describe('table rates', () => {
  it('rejects incomplete or mixed tables', async () => {
    const add = (extra: object) => addPrice(v, ids.boss, { ...base(), ...extra });
    await expect(add({})).rejects.toThrow(/Price/);
    await expect(add({ cents: 1000, durations })).rejects.toThrow(/not both/);
    await expect(add({ durations: durations.slice(1) })).rejects.toThrow(/price for 30 min is missing/);
    await expect(add({ durations: [...durations, { minutes: 45, cents: 1 }] })).rejects.toThrow(/multiple/);
    await expect(add({ groups })).rejects.toThrow(/1 player/);
    await expect(add({ durations, groups: [{ players: 3, cents: 2000 }] })).rejects.toThrow(/starts at 2/);
  });

  it('charges by the table, and existing bookings do not change when the rate does', async () => {
    await addPrice(v, ids.boss, { ...base(), durations, groups });
    const solo = await book(v, ids.player, req(600, 3), undefined, now);
    const pair = await book(v, ids.player, req(720, 2, 2), undefined, now);
    expect([solo.priceCents, pair.priceCents]).toEqual([5000, 4700]);

    const [rule] = (await settings(v, ids.boss)).prices;
    await removePrice(v, ids.boss, rule.id);
    await addPrice(v, ids.boss, { ...base(), cents: 9000 });
    const prices = (await myBookings(v, ids.player, now)).map((b) => b.priceCents);
    expect(prices).toEqual([5000, 4700]);
  });
});
