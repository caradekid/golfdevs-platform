import { and, eq, like, ne } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, creditPack, event, eventSignup, membership, membershipPlan, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import type { Venue } from '@/lib/bookings';
import { createEvent, signUp, updateEvent } from '@/lib/events';
import { addPlan, assignMember } from '@/lib/membership';
import { addPack, staffBook } from '@/lib/staff';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z');
let v: Venue;
let sim: string;

async function clean() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-edit'));
  if (old) {
    for (const table of [auditLog, payment, eventSignup, booking, event, membership, membershipPlan, creditPack, venueMember, openingHours, priceRule, resource]) {
      await a().delete(table).where(eq(table.venueId, old.id));
    }
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@edit.test'));
}

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-edit', name: 'Test', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 1000 });
  await a().insert(user).values([{ id: 'ed-boss', name: 'Boss', email: 'boss@edit.test' }, { id: 'ed-ana', name: 'Ana', email: 'ana@edit.test' }]);
  await a().insert(venueMember).values({ venueId: v.id, userId: 'ed-boss', role: 'owner' });
});
afterAll(async () => {
  await clean();
  await admin.end();
  await pool.end();
});

describe('editing', () => {
  it('moves an event, keeps the places taken and says who to tell', async () => {
    const input = {
      name: 'League', description: '', priceCents: 1000, capacity: 4, membersOnly: false, location: '',
      startDay: '2027-06-09', startMin: 600, endMin: 720, weeks: 2, resourceIds: [sim],
    };
    const { id } = await createEvent(v, 'ed-boss', { ...input, perSignup: 1 }, false, now);
    await signUp(v, 'ed-ana', id, '', now);
    const held = () => a().select().from(booking).where(and(eq(booking.eventId, id), ne(booking.status, 'cancelled')));

    expect((await updateEvent(v, 'ed-boss', id, { ...input, name: 'Winter league', priceCents: 2000 }, now)).tell).toEqual([]);

    await staffBook(v, 'ed-boss', { email: 'bea@edit.test', name: 'Bea' }, { resourceId: sim, day: '2027-06-10', startMin: 600, slots: 1, players: 1 }, now);
    await expect(updateEvent(v, 'ed-boss', id, { ...input, startDay: '2027-06-10' }, now)).rejects.toThrow(/Move or cancel/);
    expect(await held()).toHaveLength(2);

    const moved = await updateEvent(v, 'ed-boss', id, { ...input, startDay: '2027-06-11' }, now);
    expect(moved.tell).toEqual(['ana@edit.test']);
    expect((await held()).map((b) => b.startsAt.toISOString().slice(0, 10)).sort()).toEqual(['2027-06-11', '2027-06-18']);
    await expect(updateEvent(v, 'ed-ana', id, input, now)).rejects.toThrow(/permission/);
  });

  it('changes a pack in place', async () => {
    const pack = { name: 'Ten', priceCents: 9000, creditCents: 10000, validDays: 30, resourceIds: [] };
    await addPack(v, 'ed-boss', pack);
    const [made] = await a().select().from(creditPack).where(eq(creditPack.venueId, v.id));
    await addPack(v, 'ed-boss', { ...pack, priceCents: 9500 }, made.id);
    expect((await a().select().from(creditPack).where(eq(creditPack.venueId, v.id))).map((p) => p.priceCents)).toEqual([9500]);
  });

  it('keeps the terms of a plan that has subscribers', async () => {
    const plan = { name: 'Monthly', priceCents: 3000, includedHours: 4, resourceIds: [], discountPercent: 0, guestCentsPerHour: 0, weekdays: [], fromMin: 0, toMin: 1440, visibility: 'public' };
    const read = async () => (await a().select().from(membershipPlan).where(eq(membershipPlan.venueId, v.id)))[0];
    await addPlan(v, 'ed-boss', plan);
    const { id } = await read();
    await addPlan(v, 'ed-boss', { ...plan, priceCents: 3500 }, id, now);
    expect((await read()).priceCents).toBe(3500);
    await assignMember(v, 'ed-boss', 'ana@edit.test', id, now);
    await addPlan(v, 'ed-boss', { ...plan, name: 'Monthly plus', priceCents: 9900 }, id, now);
    expect(await read()).toEqual(expect.objectContaining({ name: 'Monthly plus', priceCents: 3500 }));
  });
});
