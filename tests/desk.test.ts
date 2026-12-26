import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { addon, auditLog, booking, bookingItem, credit, creditEntry, creditPack, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { type Venue } from '@/lib/bookings';
import { wallet } from '@/lib/credit';
import { sellExtra, sellPack, setNoShow, weekLoad, staffBook, staffCancel, staffMove } from '@/lib/staff';
import { dayTill } from '@/lib/till';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z');
let v: Venue;
let sim: string;
let glove: string;
let pack: string;

async function clean() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-desk'));
  if (old) {
    for (const table of [auditLog, payment, bookingItem, creditEntry, booking, credit, creditPack, addon, venueMember, openingHours, priceRule, resource]) {
      await a().delete(table).where(eq(table.venueId, old.id));
    }
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@desk.test'));
}

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-desk', name: 'Test', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 1000 });
  await a().insert(user).values({ id: 'desk-boss', name: 'Boss', email: 'boss@desk.test' });
  await a().insert(venueMember).values({ venueId: v.id, userId: 'desk-boss', role: 'owner' });
  [{ id: glove }] = await a().insert(addon).values({ venueId: v.id, name: 'Glove', priceCents: 300 }).returning();
  [{ id: pack }] = await a().insert(creditPack).values({ venueId: v.id, name: 'Ten', priceCents: 9000, creditCents: 10000, validDays: 30 }).returning();
});
afterAll(async () => {
  await clean();
  await admin.end();
  await pool.end();
});

describe('selling at the desk', () => {
  it('charges an extra apart, keeps it when the booking moves and gives it back when cancelled', async () => {
    const ana = { email: 'ana@desk.test', name: 'Ana' };
    const made = await staffBook(v, 'desk-boss', ana, { resourceId: sim, day: '2027-06-07', startMin: 600, slots: 1, players: 1 }, now, 'venue', 'cash');
    await sellExtra(v, 'desk-boss', made.id, glove, now, 'card');
    const till = await dayTill(v, 'desk-boss', '2027-06-07', now);
    expect(till.paid.map((l) => [l.kind, l.cents, l.how])).toEqual(expect.arrayContaining([['booking', 1000, 'cash'], ['extra', 300, 'card']]));

    const moved = await staffMove(v, 'desk-boss', made.id, { resourceId: sim, day: '2027-06-08', startMin: 600 }, now);
    const gone = await staffCancel(v, 'desk-boss', moved.id, now);
    expect([gone.refunded, gone.deskRefund]).toEqual([1000, 300]);
    const charges = await a().select().from(payment).where(eq(payment.venueId, v.id));
    expect(charges.map((p) => p.status)).toEqual(['refunded', 'refunded']);
    await expect(sellExtra(v, 'desk-boss', moved.id, glove, now, 'cash')).rejects.toThrow(/could not find/);
  });

  it('marks a no-show only once the booking has started', async () => {
    const made = await staffBook(v, 'desk-boss', { email: 'eva@desk.test', name: 'Eva' }, { resourceId: sim, day: '2027-06-07', startMin: 720, slots: 1, players: 1 }, now, 'venue', 'cash');
    await expect(setNoShow(v, 'desk-boss', made.id, true, now)).rejects.toThrow(/has started/);
    await setNoShow(v, 'desk-boss', made.id, true, new Date('2027-06-07T11:00:00Z'));
    const [row] = await a().select().from(booking).where(eq(booking.id, made.id));
    expect(row.noShow).toBe(true);
  });

  it('counts the simulators taken across the week', async () => {
    await staffBook(v, 'desk-boss', { email: 'iria@desk.test', name: 'Iria' }, { resourceId: sim, day: '2027-06-10', startMin: 900, slots: 1, players: 1 }, now, 'venue', 'cash');
    const week = await weekLoad(v, 'desk-boss', '2027-06-07', now);
    const thursday = week.days[3];
    expect([week.sims, week.days.length, thursday.day]).toEqual([1, 7, '2027-06-10']);
    expect([thursday.taken[week.times.indexOf(900)], thursday.taken[week.times.indexOf(960)]]).toEqual([1, 0]);
  });

  it('sells a pack with the credit ready to use', async () => {
    const sold = await sellPack(v, 'desk-boss', { email: 'Bea@desk.test', name: 'Bea' }, pack, now, 'cash');
    const [bea] = await a().select().from(user).where(eq(user.email, sold.email));
    expect((await wallet(v, bea.id, now)).map((c) => c.balance)).toEqual([10000]);
    const till = await dayTill(v, 'desk-boss', '2027-06-07', now);
    expect(till.paid.find((l) => l.kind === 'pack')).toEqual(expect.objectContaining({ cents: 9000, how: 'cash' }));
  });
});
