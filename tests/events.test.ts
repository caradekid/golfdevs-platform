import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, event, eventSignup, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { availability, book, cancel, myBookings, type Venue } from '@/lib/bookings';
import { cancelEvent, createEvent, leave, listEvents, signUp } from '@/lib/events';
import { paymentDetail, settle } from '@/lib/payments';
import { staffCancel } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z'); // Monday, 08:00 Madrid time
const day = '2027-06-09';
let v: Venue;
let sim: string;
const ids = { boss: 'ev-boss', ana: 'ev-ana', leo: 'ev-leo' };

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-events'));
  if (old) {
    for (const table of [auditLog, booking, eventSignup, event, venueMember, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@events.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-events', name: 'Events', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 20 }).returning();
  const [s] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  sim = s.id;
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1320 })));
  for (const id of Object.values(ids)) await a().insert(user).values({ id, name: id, email: `${id}@events.test` });
  await a().insert(venueMember).values({ venueId: v.id, userId: ids.boss, role: 'owner' });
});
beforeEach(async () => {
  await a().delete(booking).where(eq(booking.venueId, v.id));
  await a().delete(eventSignup).where(eq(eventSignup.venueId, v.id));
  await a().delete(event).where(eq(event.venueId, v.id));
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

const league = (extra = {}) => ({
  name: 'League', description: '', priceCents: 3000, capacity: 1, perSignup: 1, membersOnly: false, location: '',
  startDay: day, startMin: 1080, endMin: 1200, weeks: 3, resourceIds: [sim], ...extra,
});
const make = async (extra = {}, force = false) => (await createEvent(v, ids.boss, league(extra), force, now)).id;
const reserve = (userId: string, d = day) => book(v, userId, { resourceId: sim, day: d, startMin: 1080, slots: 1, players: 1 }, undefined, now);
const slot = async (d: string) => (await availability(v, d, ids.boss, undefined, now)).slots[sim].find((s) => s.startMin === 1140)!.state;

describe('events and leagues', () => {
  it('a weekly league takes its simulator every week, and cancelling it frees it', async () => {
    const id = await make();
    for (const d of [day, '2027-06-16', '2027-06-23']) expect(await slot(d)).toBe('busy');
    expect(await slot('2027-06-30')).toBe('free');
    await expect(reserve(ids.ana, '2027-06-16')).rejects.toThrow(/just booked/);
    expect(await myBookings(v, ids.boss, now)).toEqual([]);
    const [held] = await a().select().from(booking).where(eq(booking.eventId, id));
    await expect(staffCancel(v, ids.boss, held.id, now)).rejects.toThrow(/event/);
    await cancelEvent(v, ids.boss, id, now);
    expect(await slot('2027-06-16')).toBe('free');
  });

  it('warns about clashing bookings and only cancels them if confirmed', async () => {
    const mine = await reserve(ids.ana, '2027-06-16');
    await settle(v, mine.paymentId!, now);
    await expect(make()).rejects.toThrow(/1 bookings/);
    expect(await myBookings(v, ids.ana, now)).toHaveLength(1);
    const made = await createEvent(v, ids.boss, league(), true, now);
    expect(made.cancelled).toEqual([expect.objectContaining({ refunded: 2000 })]);
    expect(await myBookings(v, ids.ana, now)).toHaveLength(0);
    await expect(make({}, true)).rejects.toThrow(/another event/);
  });

  it('sign-up is paid, respects capacity and is refunded on withdrawal', async () => {
    const id = await make();
    const { paymentId } = await signUp(v, ids.ana, id, '', now);
    await expect(signUp(v, ids.leo, id, '', now)).rejects.toThrow(/places left/);
    await settle(v, paymentId!, now);
    const mine = (await listEvents(v, ids.ana, now))[0];
    expect([mine.left, mine.mine!.status]).toEqual([0, 'confirmed']);
    await expect(leave(v, ids.ana, mine.mine!.id, new Date('2027-06-09T10:00:00Z'))).rejects.toThrow(/before/);
    expect((await leave(v, ids.ana, mine.mine!.id, now)).refunded).toBe(3000);
    expect((await signUp(v, ids.leo, id, '', now)).paymentId).toBeTruthy();
  });

  it('an unpaid place is released on its own', async () => {
    const id = await make();
    const { paymentId } = await signUp(v, ids.ana, id, '', now);
    const later = new Date(now.getTime() + 11 * 60_000);
    expect((await signUp(v, ids.leo, id, '', later)).paymentId).toBeTruthy();
    expect((await paymentDetail(v, paymentId!, later)).payment.status).toBe('void');
  });

  it('two at once do not both get the last place', async () => {
    const id = await make();
    const tries = await Promise.allSettled([signUp(v, ids.ana, id, '', now), signUp(v, ids.leo, id, '', now)]);
    expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('members only, pairs, and only the owner creates', async () => {
    const members = await make({ membersOnly: true, resourceIds: [] });
    await expect(signUp(v, ids.ana, members, '', now)).rejects.toThrow(/subscribers only/);
    const pairs = await make({ perSignup: 2, resourceIds: [], location: 'Course', priceCents: 0 });
    await expect(signUp(v, ids.ana, pairs, '', now)).rejects.toThrow(/partner/);
    expect((await signUp(v, ids.ana, pairs, 'Sam', now)).paymentId).toBeUndefined();
    await expect(createEvent(v, ids.ana, league(), false, now)).rejects.toThrow(/permission/);
  });
});
