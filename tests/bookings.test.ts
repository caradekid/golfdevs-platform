import { eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import { auditLog, booking, credit, creditPack, discountCode, resource, user, venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { availability, book, cancel, myBookings, type Venue } from '@/lib/bookings';
import { buyGift, buyPack, redeem, wallet } from '@/lib/credit';
import { paymentDetail, settle } from '@/lib/payments';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const users = ['test-ana', 'test-bea'];
const [ana, bea] = users;
// A fixed, distant "now": Monday 7 June 2027 at 08:00 Madrid time
const now = new Date('2027-06-07T06:00:00Z');
const day = '2027-06-09';
let norte: Venue;
let canary: Venue;
let sim: string;

const clean = async () => {
  const a = drizzle(admin);
  await a.delete(auditLog).where(inArray(auditLog.actorId, users));
  await a.delete(booking).where(inArray(booking.userId, users));
  await a.delete(venueMember).where(inArray(venueMember.userId, users));
  await a.delete(credit).where(inArray(credit.buyerId, users));
  await a.delete(discountCode).where(like(discountCode.code, 'TEST%'));
};
const at = (startMin: number, slots = 2) => ({ resourceId: sim, day, startMin, slots, players: 2 });

/** Books and pays, as a player would. */
const paid = async (userId: string, req: ReturnType<typeof at>) => {
  const made = await book(norte, userId, req, undefined, now);
  await settle(norte, made.paymentId!, now);
  return made;
};

beforeAll(async () => {
  await admin.connect();
  const venues = await db.select().from(venue);
  norte = venues.find((v) => v.slug === 'norte-indoor')!;
  canary = venues.find((v) => v.slug === 'canary-swing')!;
  [{ id: sim }] = await withVenue(norte.id, (tx) => tx.select().from(resource).where(eq(resource.name, 'Simulator 1')));
  for (const id of users) await db.insert(user).values({ id, name: id, email: `${id}@example.test` }).onConflictDoNothing();
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await drizzle(admin).delete(user).where(inArray(user.id, users));
  await admin.end();
  await pool.end();
});

describe('bookings', () => {
  it('calculates the price on the server', async () => {
    // 16:30 to 17:30: one slot at €12 and another at €18
    expect((await book(norte, ana, at(990), undefined, now)).priceCents).toBe(3000);
  });

  it('in a per-player room, the price is multiplied', async () => {
    const [room] = await withVenue(canary.id, (tx) => tx.select().from(resource).where(eq(resource.name, 'Private room')));
    const made = await book(canary, ana, { resourceId: room.id, day, startMin: 720, slots: 2, players: 3 }, undefined, now);
    expect(made.priceCents).toBe(1500 * 2 * 3);
  });

  it('two simultaneous attempts on the same slot: only one gets it', async () => {
    const results = await Promise.allSettled([book(norte, ana, at(600), undefined, now), book(norte, bea, at(630), undefined, now)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(String((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/just booked/);
  });

  it('the active bookings limit withstands simultaneous clicks', async () => {
    const results = await Promise.allSettled([600, 660, 720, 780, 840].map((m) => book(norte, ana, at(m), undefined, now)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(norte.maxActiveBookings);
  });

  it('rejects out of hours, the past, too far ahead and too many players', async () => {
    await expect(book(norte, ana, at(480), undefined, now)).rejects.toThrow(/not available/);
    await expect(book(norte, ana, at(1350, 4), undefined, now)).rejects.toThrow(/not available/);
    await expect(book(norte, ana, { ...at(600), day: '2027-07-30' }, undefined, now)).rejects.toThrow(/in advance/);
    await expect(book(norte, ana, { ...at(600), players: 9 }, undefined, now)).rejects.toThrow(/Players/);
    await expect(book(norte, ana, { ...at(600), day: '2027-06-07' }, undefined, new Date('2027-06-07T12:00:00Z'))).rejects.toThrow(/already passed/);
  });

  it('cancelling frees the slot, respects the notice period and only its owner can do it', async () => {
    const made = await paid(ana, at(600));
    await expect(cancel(norte, bea, made.id, now)).rejects.toThrow(/We could not find/);
    await expect(cancel(canary, ana, made.id, now)).rejects.toThrow(/We could not find/);
    await expect(cancel(norte, ana, made.id, new Date(made.startsAt.getTime() - 3_600_000))).rejects.toThrow(/24 h before/);
    await cancel(norte, ana, made.id, now);
    await expect(book(norte, bea, at(600), undefined, now)).resolves.toBeDefined();
  });

  it('if a change fails, the original booking is kept', async () => {
    const mine = await paid(ana, at(600));
    await book(norte, bea, at(720), undefined, now);
    await expect(book(norte, ana, at(720), mine.id, now)).rejects.toThrow(/just booked/);
    expect((await myBookings(norte, ana, now)).map((b) => b.id)).toEqual([mine.id]);
    // And it can be moved overlapping its own previous time
    await expect(book(norte, ana, at(630), mine.id, now)).resolves.toBeDefined();
    expect(await myBookings(norte, ana, now)).toHaveLength(1);
  });

  it('the grid shows busy without saying who', async () => {
    await book(norte, ana, at(600), undefined, now);
    const seen = await availability(norte, day, bea, undefined, now);
    expect(seen.slots[sim].find((s) => s.startMin === 600)).toEqual({ startMin: 600, state: 'busy', cents: 1200, rule: expect.any(Object) });
  });
});

describe('payments', () => {
  const later = new Date(now.getTime() + 11 * 60_000);
  const state = async (userId: string, when = now) =>
    (await myBookings(norte, userId, when)).map((b) => [b.status, b.paymentStatus]);

  it('holds the slot while paying and releases it if not paid in time', async () => {
    const made = await book(norte, ana, at(600), undefined, now);
    expect(await state(ana)).toEqual([['pending', 'pending']]);
    await expect(book(norte, bea, at(600), undefined, now)).rejects.toThrow(/just booked/);
    await expect(book(norte, bea, at(600), undefined, later)).resolves.toBeDefined();
    expect((await settle(norte, made.paymentId!, later)).result).toBe('expired');
    expect(await state(ana, later)).toEqual([]);
  });

  it('paying confirms, and receiving the webhook twice does nothing more', async () => {
    const made = await book(norte, ana, at(600), undefined, now);
    const results = await Promise.all([settle(norte, made.paymentId!, now), settle(norte, made.paymentId!, now)]);
    expect(results.map((r) => r.result).sort()).toEqual(['already', 'paid']);
    expect(await state(ana, later)).toEqual([['confirmed', 'paid']]);
  });

  it('a charge from one venue cannot be paid from another', async () => {
    const made = await book(norte, ana, at(600), undefined, now);
    await expect(settle(canary, made.paymentId!, now)).rejects.toThrow(/We could not find/);
  });

  it('cancelling refunds everything', async () => {
    const made = await paid(ana, at(600));
    expect((await cancel(norte, ana, made.id, now)).refunded).toBe(made.priceCents);
  });

  it('moving to a cheaper slot refunds the difference; a dearer one is not allowed', async () => {
    const peak = await paid(ana, at(1020)); // 17:00, peak: €36
    const cheaper = await book(norte, ana, at(600), peak.id, now);
    expect(cheaper.refunded).toBe(peak.priceCents - cheaper.priceCents);
    expect(await state(ana)).toEqual([['confirmed', 'paid']]);
    await expect(book(norte, ana, at(1020), cheaper.id, now)).rejects.toThrow(/costs .* more/);
    expect((await myBookings(norte, ana, now)).map((b) => b.id)).toEqual([cheaper.id]);
    // After the partial refund, cancelling only returns what was left
    expect((await cancel(norte, ana, cheaper.id, now)).refunded).toBe(cheaper.priceCents);
  });
});

describe('codes, packs and gift cards', () => {
  const total = async (userId: string) => (await wallet(norte, userId, now)).reduce((sum, c) => sum + c.balance, 0);
  const hold = (userId: string, startMin: number, resourceId = sim) => book(norte, userId, { ...at(startMin), resourceId }, undefined, now);
  const code = (values: Partial<typeof discountCode.$inferInsert> & { code: string }) =>
    drizzle(admin).insert(discountCode).values({ venueId: norte.id, ...(values.amountCents ? {} : { percent: 50 }), ...values });
  let pack: string;
  const buy = async (userId: string) => {
    const { paymentId } = await buyPack(norte, userId, pack);
    await settle(norte, paymentId, now);
  };

  beforeAll(async () => {
    const sims = await withVenue(norte.id, (tx) => tx.select().from(resource).where(inArray(resource.name, ['Simulator 1', 'Simulator 3'])));
    [{ id: pack }] = await drizzle(admin).insert(creditPack)
      .values({ venueId: norte.id, name: 'TEST pack', priceCents: 12000, creditCents: 20000, validDays: 365, resourceIds: sims.map((r) => r.id) })
      .returning();
  });
  afterAll(async () => {
    await drizzle(admin).delete(creditPack).where(eq(creditPack.id, pack));
  });

  it('a pack gives no credit until paid, and paying twice does not double it', async () => {
    const { paymentId } = await buyPack(norte, ana, pack);
    expect(await total(ana)).toBe(0);
    await Promise.all([settle(norte, paymentId, now), settle(norte, paymentId, now)]);
    expect(await total(ana)).toBe(20000);
  });

  it('paying with credit, and cancelling returns the credit and the card amount', async () => {
    await code({ code: 'TESTHALF' });
    await buy(ana);
    const made = await hold(ana, 600); // €24
    const done = await settle(norte, made.paymentId!, now, { code: 'testhalf', useCredit: true, userId: ana });
    expect([done.payment.amountCents, await total(ana)]).toEqual([0, 20000 - 1200]);
    expect(await cancel(norte, ana, made.id, now)).toMatchObject({ refunded: 0, credited: 1200 });
    expect(await total(ana)).toBe(20000);
  });

  it("you cannot use someone else's credit, or a pack on a simulator it does not cover", async () => {
    await buy(ana);
    const [two] = await withVenue(norte.id, (tx) => tx.select().from(resource).where(eq(resource.name, 'Simulator 2')));
    const other = await hold(ana, 600, two.id);
    expect((await paymentDetail(norte, other.paymentId!, now, { useCredit: true, userId: ana })).quote.fromCredit).toBe(0);
    const stranger = await hold(bea, 720);
    expect((await paymentDetail(norte, stranger.paymentId!, now, { useCredit: true, userId: ana })).quote.fromCredit).toBe(0);
  });

  it('two simultaneous payments do not spend more credit than there is', async () => {
    const gift = await buyGift(norte, ana, 3000);
    await settle(norte, gift.paymentId, now);
    await redeem(norte, ana, gift.code, now);
    const holds = [await hold(ana, 600), await hold(ana, 720)]; // €24 each
    await Promise.all(holds.map((h) => settle(norte, h.paymentId!, now, { useCredit: true, userId: ana })));
    expect(await total(ana)).toBe(0);
    const paidByCard = await Promise.all(holds.map(async (h) => (await paymentDetail(norte, h.paymentId!, now)).payment.amountCents));
    expect(paidByCard.sort((a, b) => a - b)).toEqual([0, 1800]);
  });

  it('a gift card is redeemed only once, and only after it is paid for', async () => {
    const gift = await buyGift(norte, ana, 5000);
    await expect(redeem(norte, bea, gift.code, now)).rejects.toThrow(/not valid/);
    await settle(norte, gift.paymentId, now);
    await redeem(norte, bea, gift.code.toLowerCase(), now);
    await expect(redeem(norte, ana, gift.code, now)).rejects.toThrow(/not valid/);
    await expect(redeem(canary, ana, gift.code, now)).rejects.toThrow(/not valid/);
    expect([await total(ana), await total(bea)]).toEqual([0, 5000]);
  });

  it('expired, inactive or used-up codes give no discount', async () => {
    await code({ code: 'TESTOLD', expiresOn: '2027-06-01' });
    await code({ code: 'TESTOFF', active: false });
    await code({ code: 'TESTONE', amountCents: 500, maxUses: 1 });
    const first = await hold(ana, 600);
    for (const bad of ['TESTOLD', 'TESTOFF', 'NOSUCH']) {
      await expect(settle(norte, first.paymentId!, now, { code: bad })).rejects.toThrow(/code/);
    }
    expect((await settle(norte, first.paymentId!, now, { code: 'TESTONE' })).payment.amountCents).toBe(1900);
    const second = await hold(bea, 720);
    await expect(settle(norte, second.paymentId!, now, { code: 'TESTONE' })).rejects.toThrow(/used up/);
  });

  it('moving a booking keeps the discount', async () => {
    await code({ code: 'TESTHALVED' });
    const made = await hold(ana, 1020); // €36
    await settle(norte, made.paymentId!, now, { code: 'TESTHALVED' });
    const moved = await book(norte, ana, at(600), made.id, now); // €24, at 50%: €12
    expect([moved.priceCents, moved.refunded]).toEqual([1200, 600]);
  });
});
