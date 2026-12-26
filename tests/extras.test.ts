import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { addon, auditLog, booking, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { book, cancel, myBookings, type Venue } from '@/lib/bookings';
import { cancelSeries, staffSeries } from '@/lib/groups';
import { paymentDetail, settle } from '@/lib/payments';
import { addAddon, calendar, staffMove } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z'); // Monday, 08:00 Madrid time
const day = '2027-06-09';
let v: Venue;
let sims: string[];
let clubs: string;
const ids = { boss: 'ex-boss', ana: 'ex-ana' };

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-extras'));
  if (old) {
    for (const table of [auditLog, booking, addon, venueMember, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@extras.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-extras', name: 'Extras', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 3 }).returning();
  sims = [];
  for (const [i, name] of ['S1', 'S2'].entries()) {
    const [s] = await a().insert(resource).values({ venueId: v.id, name, kind: 'private', capacity: 4, sortOrder: i }).returning();
    sims.push(s.id);
    await a().insert(priceRule).values({ venueId: v.id, resourceId: s.id, fromMin: 0, toMin: 960, centsPerSlot: 2000 });
    await a().insert(priceRule).values({ venueId: v.id, resourceId: s.id, fromMin: 960, toMin: 1440, centsPerSlot: 3000 });
  }
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1320 })));
  for (const id of Object.values(ids)) await a().insert(user).values({ id, name: id, email: `${id}@extras.test` });
  await a().insert(venueMember).values({ venueId: v.id, userId: ids.boss, role: 'owner' });
  await addAddon(v, ids.boss, 'Clubs', 800);
  [{ id: clubs }] = await a().select().from(addon).where(eq(addon.venueId, v.id));
});
beforeEach(async () => {
  await a().delete(booking).where(eq(booking.venueId, v.id));
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

const req = (startMin: number) => ({ resourceId: sims[0], day, startMin, slots: 1, players: 1 });
const payWithClubs = async (startMin: number) => {
  const made = await book(v, ids.ana, req(startMin), undefined, now);
  const done = await settle(v, made.paymentId!, now, { addons: [clubs] });
  return { id: made.id, paymentId: made.paymentId!, paid: done.payment.amountCents };
};

describe('extras', () => {
  it('added to the payment, shown on the booking and refunded on cancellation', async () => {
    const b = await payWithClubs(720);
    expect(b.paid).toBe(2800);
    expect((await myBookings(v, ids.ana, now))[0].items.map((i) => i.name)).toEqual(['Clubs']);
    expect((await cancel(v, ids.ana, b.id, now)).refunded).toBe(2800);
  });

  it('moving to a cheaper slot does not refund the extra', async () => {
    const b = await payWithClubs(1020);
    const moved = await book(v, ids.ana, req(720), b.id, now);
    expect(moved.refunded).toBe(1000);
    expect((await paymentDetail(v, b.paymentId, now)).items).toHaveLength(1);
  });

  it('the team keeps it when moving the booking', async () => {
    const b = await payWithClubs(720);
    const moved = await staffMove(v, ids.boss, b.id, { resourceId: sims[1], day, startMin: 780 }, now);
    expect((await calendar(v, ids.boss, day)).items.filter((i) => i.bookingId === moved.id)).toHaveLength(1);
  });
});

describe('groups and series', () => {
  const series = (extra = {}) => ({ resourceIds: sims, day, startMin: 1080, slots: 2, players: 4, weeks: 3, ...extra });
  const who = { email: 'group@extras.test', name: 'Group' };

  it("books everything at once, without a player's limit, and cancels as a whole", async () => {
    const made = await staffSeries(v, ids.boss, who, series(), now);
    expect(made).toHaveLength(6);
    const [first] = await a().select().from(booking).where(eq(booking.id, made[0].id));
    const done = await cancelSeries(v, ids.boss, first.seriesId!, now);
    expect([done.count, done.refunded]).toEqual([6, 6 * 6000]);
  });

  it('if one slot is taken nothing is booked', async () => {
    await book(v, ids.ana, { ...req(1080), day: '2027-06-16' }, undefined, now);
    await expect(staffSeries(v, ids.boss, who, series(), now)).rejects.toThrow(/S1 on 16\/06\/2027/);
    expect(await a().select().from(booking).where(eq(booking.venueId, v.id))).toHaveLength(1);
    await expect(staffSeries(v, ids.ana, who, series(), now)).rejects.toThrow(/permission/);
  });
});
