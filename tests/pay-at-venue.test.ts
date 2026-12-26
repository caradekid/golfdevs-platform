import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, credit, creditEntry, creditPack, event, eventSignup, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { book, cancel, myBookings, type Venue } from '@/lib/bookings';
import { buyGift, creditOnBooking } from '@/lib/credit';
import { createEvent, paySignup, signUp } from '@/lib/events';
import { markPaid, sellPack } from '@/lib/staff';
import { dayTill } from '@/lib/till';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const ana = 'test-desk-ana';
const owner = 'test-desk-boss';
// Monday 12 July 2027. Its own venue: with a later clock it would release other tests' holds
const now = new Date('2027-07-12T06:00:00Z');
let norte: Venue;
let sim: string;

const a = () => drizzle(admin);
async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-at-venue'));
  if (old) {
    for (const table of [auditLog, creditEntry, payment, eventSignup, booking, event, credit, creditPack, venueMember, openingHours, priceRule, resource]) {
      await a().delete(table).where(eq(table.venueId, old.id));
    }
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@at-venue.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [norte] = await a().insert(venue).values({ slug: 'test-at-venue', name: 'At venue', timezone: 'Europe/Madrid', slotMinutes: 30, maxAdvanceDays: 60, maxActiveBookings: 9, payAtVenue: true }).returning();
  const [s] = await a().insert(resource).values({ venueId: norte.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  sim = s.id;
  await a().insert(priceRule).values([
    { venueId: norte.id, resourceId: sim, fromMin: 0, toMin: 1020, centsPerSlot: 1200 },
    { venueId: norte.id, resourceId: sim, fromMin: 1020, toMin: 1440, centsPerSlot: 1800 },
  ]);
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: norte.id, weekday, opensMin: 540, closesMin: 1320 })));
  await a().insert(user).values([ana, owner].map((id) => ({ id, name: id, email: `${id}@at-venue.test` })));
  await a().insert(venueMember).values({ venueId: norte.id, userId: owner, role: 'owner' });
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

describe('paying at the venue', () => {
  const at = (startMin: number) => ({ resourceId: sim, day: '2027-07-14', startMin, slots: 2, players: 2 });

  it('confirms without a card, owes it at the venue, and moving or cancelling keeps that straight', async () => {
    const made = await book(norte, ana, at(600), undefined, now);
    const mine = async () => (await myBookings(norte, ana, now))[0];
    expect(await mine()).toMatchObject({ status: 'confirmed', paymentStatus: 'pending', method: 'venue', priceCents: 2400 });

    // To a dearer time: allowed, since nothing has been paid yet
    await book(norte, ana, at(1080), made.id, now);
    expect(await mine()).toMatchObject({ paymentStatus: 'pending', method: 'venue', priceCents: 3600 });

    const gone = await cancel(norte, ana, (await mine()).id, now);
    expect(gone.refunded).toBe(0);
  });

  it('sells nothing online', () => {
    expect(() => buyGift(norte, ana, 3000)).toThrow(/at the venue/);
  });
});

describe('packs and events at the venue', () => {
  it('uses their credit when collecting, and only the rest is money in', async () => {
    const [pack] = await withVenue(norte.id, (tx) => tx.insert(creditPack).values({ venueId: norte.id, name: 'TEST desk', priceCents: 1000, creditCents: 1000, validDays: 30 }).returning());
    await sellPack(norte, owner, { email: `${ana}@at-venue.test`, name: ana }, pack.id, now);
    const made = await book(norte, ana, { resourceId: sim, day: '2027-07-15', startMin: 600, slots: 2, players: 1 }, undefined, now);
    expect(await creditOnBooking(norte, made.id, now)).toBe(1000);

    await markPaid(norte, owner, made.id, now, 'cash', true);
    expect((await myBookings(norte, ana, now))[0]).toMatchObject({ paymentStatus: 'paid' });
    expect(await creditOnBooking(norte, made.id, now)).toBe(0);
    const [charge] = await withVenue(norte.id, (tx) => tx.select().from(payment).where(eq(payment.bookingId, made.id)));
    expect(charge.amountCents).toBe(made.priceCents - 1000);

    // Cancelling gives the credit back and refunds only the cash
    const gone = await cancel(norte, ana, made.id, now);
    expect(gone).toMatchObject({ refunded: made.priceCents - 1000, credited: 1000 });
  });

  it('a paid sign-up is confirmed, owed, and collected at the till', async () => {
    const { id } = await createEvent(norte, owner, {
      name: 'TEST desk cup', description: '', priceCents: 2000, capacity: 8, perSignup: 1, membersOnly: false, location: 'Course',
      startDay: '2027-07-20', startMin: 600, endMin: 720, weeks: 1, resourceIds: [],
    }, false, now);
    expect(await signUp(norte, ana, id, '', now)).toMatchObject({ paymentId: undefined, owed: { cents: 2000 } });
    const till = () => dayTill(norte, owner, '2027-07-20', now);
    const [due] = (await till()).due;
    expect(due).toMatchObject({ kind: 'event', cents: 2000 });

    await paySignup(norte, owner, due.id, now, 'card');
    expect((await till()).due).toEqual([]);
  });
});
