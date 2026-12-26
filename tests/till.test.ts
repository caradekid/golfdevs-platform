import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import type { Venue } from '@/lib/bookings';
import { markPaid, staffBook } from '@/lib/staff';
import { dayTill } from '@/lib/till';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z');
let v: Venue;
let sim: string;

async function clean() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-till'));
  if (old) {
    for (const table of [auditLog, booking, venueMember, openingHours, priceRule, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@till.test'));
}

const book = (email: string, day: string, startMin: number, pay: 'venue' | 'link', tender?: 'cash' | 'card') =>
  staffBook(v, 'till-desk', { email, name: email.split('@')[0] }, { resourceId: sim, day, startMin, slots: 1, players: 1 }, now, pay, tender);

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-till', name: 'Test', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 1000 });
  await a().insert(user).values({ id: 'till-desk', name: 'Desk', email: 'desk@till.test' });
  await a().insert(venueMember).values({ venueId: v.id, userId: 'till-desk', role: 'staff' });
});
afterAll(async () => {
  await clean();
  await admin.end();
  await pool.end();
});

describe('till', () => {
  it('splits the day into what is owed and what came in, and how', async () => {
    await book('cash@till.test', '2027-06-07', 600, 'venue', 'cash');
    await book('card@till.test', '2027-06-07', 660, 'venue', 'card');
    const owes = await book('owes@till.test', '2027-06-07', 720, 'link');
    await book('tomorrow@till.test', '2027-06-08', 600, 'link');

    const before = await dayTill(v, 'till-desk', '2027-06-07', now);
    expect(before.due.map((l) => [l.name, l.cents])).toEqual([['owes', 1000]]);
    expect(before.paid.map((l) => l.how).sort()).toEqual(['card', 'cash']);
    expect(before.earlierCents).toBe(0);

    await markPaid(v, 'till-desk', owes.id, now, 'card');
    const after = await dayTill(v, 'till-desk', '2027-06-07', now);
    expect(after.due).toEqual([]);
    expect(after.paid.filter((l) => l.how === 'card')).toHaveLength(2);
  });

  it('says what was left unpaid from earlier days', async () => {
    const later = await dayTill(v, 'till-desk', '2027-06-09', new Date('2027-06-09T06:00:00Z'));
    expect(later.earlierCents).toBe(1000);
    expect(later.paid).toEqual([]);
  });

  it('is only for the team', async () => {
    const [player] = await a().select().from(user).where(eq(user.email, 'cash@till.test'));
    await expect(dayTill(v, player.id, '2027-06-07', now)).rejects.toThrow(/permission/);
  });
});
