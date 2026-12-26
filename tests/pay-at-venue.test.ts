import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import { auditLog, booking, resource, user, venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { book, cancel, myBookings, type Venue } from '@/lib/bookings';
import { buyGift } from '@/lib/credit';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const ana = 'test-desk-ana';
// Monday 12 July 2027, far from the days other tests use
const now = new Date('2027-07-12T06:00:00Z');
let norte: Venue;
let sim: string;

const clean = async () => {
  const a = drizzle(admin);
  await a.delete(auditLog).where(inArray(auditLog.actorId, [ana]));
  await a.delete(booking).where(eq(booking.userId, ana));
  await a.delete(venueMember).where(eq(venueMember.userId, ana));
};

beforeAll(async () => {
  await admin.connect();
  const [found] = await db.select().from(venue).where(eq(venue.slug, 'norte-indoor'));
  // Only this copy pays at the venue: the shared test venue is left as it is
  norte = { ...found, payAtVenue: true };
  [{ id: sim }] = await withVenue(norte.id, (tx) => tx.select().from(resource).where(eq(resource.name, 'Simulator 2')));
  await db.insert(user).values({ id: ana, name: ana, email: `${ana}@example.test` }).onConflictDoNothing();
  await clean();
});
afterAll(async () => {
  await clean();
  await drizzle(admin).delete(user).where(eq(user.id, ana));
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
