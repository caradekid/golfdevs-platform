import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, clientNote, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import type { Venue } from '@/lib/bookings';
import { clientFile } from '@/lib/clients';
import { staffBook } from '@/lib/staff';
import { hasEmail } from '@/lib/time';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const boss = 'test-phone-boss';
const now = new Date('2027-06-07T06:00:00Z');
let v: Venue;
let sim: string;

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-phone'));
  if (old) {
    const members = await a().select().from(venueMember).where(eq(venueMember.venueId, old.id));
    for (const table of [auditLog, payment, booking, clientNote, venueMember, openingHours, priceRule, resource]) {
      await a().delete(table).where(eq(table.venueId, old.id));
    }
    await a().delete(venue).where(eq(venue.id, old.id));
    for (const m of members) await a().delete(user).where(eq(user.id, m.userId));
    await a().delete(user).where(like(user.name, 'Phone %'));
  }
  await a().delete(user).where(eq(user.id, boss));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-phone', name: 'Phone', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 9, payAtVenue: true }).returning();
  const [s] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  sim = s.id;
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1320 })));
  await a().insert(user).values({ id: boss, name: boss, email: `${boss}@phone.test` });
  await a().insert(venueMember).values({ venueId: v.id, userId: boss, role: 'owner' });
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

const at = (startMin: number) => ({ resourceId: sim, day: '2027-06-09', startMin, slots: 1, players: 1 });
const caller = { email: '', name: 'Phone Caller', phone: '600111222' };

describe('booking someone without an email', () => {
  it('keeps their name and mobile, owes it at the venue, and knows them the next time', async () => {
    const first = await staffBook(v, boss, caller, at(600), now, 'later');
    const second = await staffBook(v, boss, caller, at(720), now, 'later');
    const rows = await a().select({ userId: booking.userId, email: user.email }).from(booking)
      .innerJoin(user, eq(user.id, booking.userId)).where(eq(booking.venueId, v.id));
    expect(new Set(rows.map((r) => r.userId)).size).toBe(1);
    expect(hasEmail(rows[0].email)).toBe(false);
    const file = await clientFile(v, boss, rows[0].userId, now);
    expect(file).toMatchObject({ name: 'Phone Caller', phone: '600111222' });
    expect(file!.debts.map((d) => d.cents)).toEqual([2000, 2000]);
    expect([first.paymentId, second.paymentId].every(Boolean)).toBe(true);
  });

  it('cannot send them a payment link', async () => {
    await expect(staffBook(v, boss, caller, at(840), now, 'link')).rejects.toThrow(/needs an email/);
  });
});
