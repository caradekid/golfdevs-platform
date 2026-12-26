import { eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import { auditLog, booking, closure, resource, user, venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { myBookings, type Venue } from '@/lib/bookings';
import { addClosure, addCode, calendar, history, markPaid, members, offers, saveRules, setMember, staffBook, staffCancel, staffMove } from '@/lib/staff';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z');
const day = '2027-06-09';
let v: Venue;
let other: Venue;
let sim: string;
const ids = { boss: 'st-boss', desk: 'st-desk', nobody: 'st-nobody' };

async function clean() {
  const rows = await a().select().from(venue).where(eq(venue.slug, 'test-manage'));
  if (rows.length) {
    const id = rows[0].id;
    await a().delete(auditLog).where(eq(auditLog.venueId, id));
    await a().delete(booking).where(eq(booking.venueId, id));
    await a().delete(closure).where(eq(closure.venueId, id));
    await a().delete(venueMember).where(eq(venueMember.venueId, id));
    await a().delete(resource).where(eq(resource.venueId, id));
    await a().delete(venue).where(eq(venue.id, id));
  }
  await a().delete(user).where(like(user.email, '%@manage.test'));
}

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-manage', name: 'Test', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  [other] = await db.select().from(venue).where(eq(venue.slug, 'norte-indoor'));
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  const { openingHours, priceRule } = await import('@/db/schema');
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 1000 });
  for (const id of Object.values(ids)) await a().insert(user).values({ id, name: id, email: `${id}@manage.test` });
  await a().insert(venueMember).values([{ venueId: v.id, userId: ids.boss, role: 'owner' }, { venueId: v.id, userId: ids.desk, role: 'staff' }]);
});
afterAll(async () => {
  await clean();
  await admin.end();
  await pool.end();
});

const req = (startMin: number) => ({ resourceId: sim, day, startMin, slots: 1, players: 2 });
const rules = { name: 'Test', maxAdvanceDays: 14, maxActiveBookings: 1, cancelNoticeHours: 24 };

describe('venue management', () => {
  it('someone outside the team cannot see or touch anything', async () => {
    await expect(calendar(v, ids.nobody, day)).rejects.toThrow(/permission/);
    await expect(staffBook(v, ids.nobody, { email: 'x@manage.test', name: '' }, req(600), now)).rejects.toThrow(/permission/);
    await expect(history(v, ids.nobody)).rejects.toThrow(/permission/);
    // Owning this venue gives nothing at another
    await expect(calendar(other, ids.boss, day)).rejects.toThrow(/permission/);
  });

  it('staff cannot change rules or team', async () => {
    await expect(saveRules(v, ids.desk, rules)).rejects.toThrow(/permission/);
    await expect(members(v, ids.desk)).rejects.toThrow(/permission/);
    await expect(offers(v, ids.desk)).rejects.toThrow(/permission/);
    await expect(addCode(v, ids.desk, { code: 'FREE', percent: 100 })).rejects.toThrow(/permission/);
    await expect(setMember(v, ids.desk, 'x@manage.test', 'owner')).rejects.toThrow(/permission/);
  });

  it('books by hand without player limits, moves, cancels and leaves history', async () => {
    const customer = { email: 'Customer@manage.test', name: 'Customer' };
    const first = await staffBook(v, ids.desk, customer, req(600), now);
    await staffBook(v, ids.desk, customer, req(720), now);
    await expect(staffMove(v, ids.desk, first.id, { resourceId: sim, day, startMin: 720 }, now)).rejects.toThrow(/just booked/);
    const moved = await staffMove(v, ids.desk, first.id, { resourceId: sim, day, startMin: 840 }, now);
    await staffCancel(v, ids.desk, moved.id, now);
    expect((await myBookings(v, first.userId, now))).toHaveLength(1);
    expect((await calendar(v, ids.desk, day)).bookings.map((b) => b.email)).toEqual(['customer@manage.test']);
    expect((await history(v, ids.desk)).length).toBeGreaterThanOrEqual(5);
  });

  it('if two people move the same booking at once, it is not duplicated', async () => {
    const made = await staffBook(v, ids.desk, { email: 'double@manage.test', name: '' }, req(900), now);
    // The row is locked so both requests read the booking before either changes it
    await admin.query('begin');
    await admin.query('select 1 from booking where id = $1 for update', [made.id]);
    const moves = Promise.allSettled([
      staffMove(v, ids.desk, made.id, { resourceId: sim, day, startMin: 960 }, now),
      staffMove(v, ids.boss, made.id, { resourceId: sim, day, startMin: 1020 }, now),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await admin.query('commit');
    const results = await moves;
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const mine = await myBookings(v, made.userId, now);
    expect(mine).toHaveLength(1);
    await staffCancel(v, ids.desk, mine[0].id, now);
  });

  it('charge at the venue or by link; moving keeps the price and cancelling refunds it', async () => {
    const made = await staffBook(v, ids.desk, { email: 'charge@manage.test', name: '' }, req(1080), now, 'link');
    const mine = async () => (await myBookings(v, made.userId, now))[0];
    expect((await mine()).paymentStatus).toBe('pending');
    await expect(markPaid(v, ids.nobody, made.id, now)).rejects.toThrow(/permission/);
    await markPaid(v, ids.desk, made.id, now);
    await expect(markPaid(v, ids.desk, made.id, now)).rejects.toThrow(/no pending charge/);
    const moved = await staffMove(v, ids.desk, made.id, { resourceId: sim, day, startMin: 1140 }, now);
    expect([(await mine()).paymentStatus, moved.priceCents]).toEqual(['paid', made.priceCents]);
    expect((await staffCancel(v, ids.desk, moved.id, now)).refunded).toBe(made.priceCents);
  });

  it('does not let you close a day with bookings', async () => {
    await expect(addClosure(v, ids.desk, day, 'works')).rejects.toThrow(/1 bookings/);
  });

  it('the venue is never left without an owner', async () => {
    await expect(setMember(v, ids.boss, `${ids.boss}@manage.test`, 'staff')).rejects.toThrow(/at least one owner/);
  });

  it('the history cannot be deleted from the application', async () => {
    const attempt = withVenue(v.id, (tx) => tx.delete(auditLog).where(inArray(auditLog.venueId, [v.id])));
    await expect(attempt.catch((e) => Promise.reject(e.cause))).rejects.toThrow(/permission denied/);
  });
});
