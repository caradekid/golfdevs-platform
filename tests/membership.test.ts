import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, membership, membershipPlan, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { book, cancel, type Venue } from '@/lib/bookings';
import { addPlan, assignMember, buyMembership, myMembership, plansFor, setLeaving } from '@/lib/membership';
import { paymentDetail, settle } from '@/lib/payments';
import { staffBook } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z'); // Monday, 08:00 Madrid time
const day = '2027-06-09';
let v: Venue;
let sims: string[];
let club: string;
let offPeak: string;
const ids = { boss: 'mb-boss', member: 'mb-member' };

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-members'));
  if (old) {
    for (const table of [auditLog, booking, membership, membershipPlan, venueMember, resource]) {
      await a().delete(table).where(eq(table.venueId, old.id));
    }
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@members.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-members', name: 'Members', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 20 }).returning();
  sims = [];
  for (const [i, name] of ['S1', 'S2'].entries()) {
    const [s] = await a().insert(resource).values({ venueId: v.id, name, kind: 'private', capacity: 4, sortOrder: i }).returning();
    sims.push(s.id);
    await a().insert(priceRule).values({ venueId: v.id, resourceId: s.id, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  }
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1320 })));
  for (const id of Object.values(ids)) await a().insert(user).values({ id, name: id, email: `${id}@members.test` });
  await a().insert(venueMember).values({ venueId: v.id, userId: ids.boss, role: 'owner' });
  const base = { resourceIds: [sims[0]], guestCentsPerHour: 500, weekdays: [], fromMin: 0, toMin: 1440, visibility: 'public' };
  await addPlan(v, ids.boss, { ...base, name: 'Club', priceCents: 5000, includedHours: 2, discountPercent: 25 });
  await addPlan(v, ids.boss, { ...base, name: 'Off-peak', priceCents: 3000, includedHours: 10, discountPercent: 0, resourceIds: [], weekdays: [1, 2, 3, 4, 5], fromMin: 720, toMin: 960, visibility: 'link' });
  const plans = await a().select().from(membershipPlan).where(eq(membershipPlan.venueId, v.id));
  club = plans.find((p) => p.name === 'Club')!.id;
  offPeak = plans.find((p) => p.name === 'Off-peak')!.id;
});
beforeEach(async () => {
  await a().delete(booking).where(eq(booking.venueId, v.id));
  await a().delete(membership).where(eq(membership.venueId, v.id));
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

const join = async (planId: string) => {
  const { paymentId } = await buyMembership(v, ids.member, planId, now);
  await settle(v, paymentId, now);
};
const req = (startMin: number, extra: Partial<{ resourceId: string; slots: number; players: number; day: string }> = {}) =>
  ({ resourceId: sims[0], day, startMin, slots: 1, players: 1, ...extra });
const pay = async (r: ReturnType<typeof req>) => {
  const made = await book(v, ids.member, r, undefined, now);
  const done = await settle(v, made.paymentId!, now);
  return { id: made.id, paid: done.payment.amountCents, paymentId: made.paymentId! };
};

describe('memberships', () => {
  it("uses up the month's hours, then applies the discount, and cancelling gives them back", async () => {
    await join(club);
    const first = await pay(req(600, { slots: 2 }));
    expect(first.paid).toBe(0);
    expect((await pay(req(780))).paid).toBe(1500);
    await cancel(v, ids.member, first.id, now);
    expect((await pay(req(900))).paid).toBe(0);
    expect((await myMembership(v, ids.member, now))!.used).toBe(60);
  });

  it('guests pay their share and the hours do not apply on another simulator', async () => {
    await join(club);
    expect((await pay(req(600, { players: 3 }))).paid).toBe(1000);
    expect((await pay(req(720, { resourceId: sims[1] }))).paid).toBe(1500);
  });

  it('the next month has its own hours and generates its fee only once', async () => {
    await join(club);
    await pay(req(600, { slots: 2 }));
    expect((await pay(req(600, { day: '2027-07-09', slots: 2 }))).paid).toBe(0);
    const later = new Date('2027-07-10T06:00:00Z');
    await myMembership(v, ids.member, later);
    const mine = (await myMembership(v, ids.member, later))!;
    expect(mine.fees.map((f) => f.status)).toEqual(['paid', 'paid']);
    expect(mine.used).toBe(120);
  });

  it('two simultaneous payments do not use more hours than there are', async () => {
    await join(club);
    const holds = [await book(v, ids.member, req(600, { slots: 2 }), undefined, now), await book(v, ids.member, req(780, { slots: 2 }), undefined, now)];
    const paid = await Promise.all(holds.map(async (h) => (await settle(v, h.paymentId!, now)).payment.amountCents));
    expect(paid.sort((x, y) => x - y)).toEqual([0, 3000]);
  });

  it('the off-peak plan only applies in its band, and the link-only one is not listed', async () => {
    expect((await plansFor(v)).map((p) => p.name)).toEqual(['Club']);
    expect((await plansFor(v, offPeak)).map((p) => p.name)).toEqual(['Off-peak', 'Club']);
    await join(offPeak);
    expect((await pay(req(720))).paid).toBe(0);
    expect((await pay(req(1080))).paid).toBe(2000);
    await expect(buyMembership(v, ids.member, club, now)).rejects.toThrow(/active/);
  });

  it('the team signs someone up at the venue and their bookings get the benefits straight away', async () => {
    await assignMember(v, ids.boss, `${ids.member}@members.test`, club, now);
    const made = await staffBook(v, ids.boss, { email: `${ids.member}@members.test`, name: '' }, req(600), now);
    expect(made.priceCents).toBe(0);
    expect((await paymentDetail(v, made.paymentId!, now)).payment.amountCents).toBe(0);
  });

  it('leaving takes effect at the end of the month and leaves no bookings with benefits behind', async () => {
    await join(club);
    const next = await pay(req(600, { day: '2027-07-09' }));
    await expect(setLeaving(v, ids.member, true, now)).rejects.toThrow(/cancel them first/);
    await cancel(v, ids.member, next.id, now);
    await setLeaving(v, ids.member, true, now);
    expect((await pay(req(600, { day: '2027-07-09' }))).paid).toBe(2000);
    expect(await myMembership(v, ids.member, new Date('2027-07-08T06:00:00Z'))).toBeNull();
  });

  it("moving a member's booking does not use the hours twice or overcharge", async () => {
    await join(club);
    const two = await pay(req(600, { slots: 2 }));
    await book(v, ids.member, req(780, { slots: 2 }), two.id, now);
    expect((await myMembership(v, ids.member, now))!.used).toBe(120);
  });
});
