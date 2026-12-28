import { randomInt } from 'node:crypto';
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { addon, auditLog, booking, credit, creditEntry, creditPack, discountCode, payment } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { BookingError, type Venue } from './bookings';
import { memberBenefit } from './membership';
import { dayIn, euros } from './time';
import { paysAtVenue } from './env';

export const GIFT_DAYS = 365;
export const GIFT_MIN = 1000;
export const GIFT_MAX = 50_000;

const balance = sql<number>`coalesce((select sum(${creditEntry.deltaCents}) from ${creditEntry} where ${creditEntry.creditId} = ${credit.id}), 0)::int`;
const covers = (ids: string[] | null, resourceId: string) => !ids || ids.includes(resourceId);

/** A player's live credit, soonest to expire first. With `lock`, nobody else spends it at the same time. */
async function balances(tx: Tx, userId: string, now: Date, lock = false) {
  const query = tx.select().from(credit).where(eq(credit.ownerId, userId)).orderBy(asc(credit.expiresAt), asc(credit.id));
  const rows = await (lock ? query.for('update') : query);
  const alive = rows.filter((c) => c.activatedAt && c.expiresAt && c.expiresAt > now);
  if (!alive.length) return [];
  const sums = await tx.select({ id: creditEntry.creditId, total: sql<number>`sum(${creditEntry.deltaCents})::int` })
    .from(creditEntry).where(inArray(creditEntry.creditId, alive.map((c) => c.id))).groupBy(creditEntry.creditId);
  return alive.map((c) => ({ ...c, balance: sums.find((s) => s.id === c.id)?.total ?? 0 })).filter((c) => c.balance > 0);
}

export const wallet = (v: Venue, userId: string, now = new Date()) => withVenue(v.id, (tx) => balances(tx, userId, now));

/** What can be taken from their packs and gifts for this booking. */
export async function creditFor(tx: Tx, b: { userId: string; resourceId: string }, now: Date, lock = false) {
  return (await balances(tx, b.userId, now, lock)).filter((c) => covers(c.resourceIds, b.resourceId));
}

export const creditOnBooking = (v: Venue, bookingId: string, now = new Date()) => withVenue(v.id, async (tx) => {
  const [found] = await tx.select().from(booking).where(eq(booking.id, bookingId));
  return found ? (await creditFor(tx, found, now)).reduce((sum, c) => sum + c.balance, 0) : 0;
});

/** Spends their credit on a booking's pending charge and returns what is still to collect. */
export async function spendOnCharge(tx: Tx, v: Venue, bookingId: string, now: Date) {
  const [charge] = await tx.select().from(payment).where(and(eq(payment.bookingId, bookingId), eq(payment.status, 'pending'))).for('update');
  const [found] = await tx.select().from(booking).where(eq(booking.id, bookingId));
  if (!charge || !found) return 0;
  let left = charge.amountCents;
  for (const c of await creditFor(tx, found, now, true)) {
    const cents = Math.min(left, c.balance);
    if (cents > 0) await tx.insert(creditEntry).values({ venueId: v.id, creditId: c.id, bookingId, deltaCents: -cents });
    left -= cents;
  }
  if (left !== charge.amountCents) await tx.update(payment).set({ amountCents: left }).where(eq(payment.id, charge.id));
  return charge.amountCents - left;
}

async function codeDiscount(tx: Tx, v: Venue, raw: string, gross: number, now: Date, lock: boolean) {
  const query = tx.select().from(discountCode).where(eq(discountCode.code, raw.trim().toUpperCase()));
  const [found] = await (lock ? query.for('update') : query);
  if (!found || !found.active || (found.expiresOn && found.expiresOn < dayIn(now, v.timezone))) {
    throw new BookingError('That code is not valid');
  }
  if (found.maxUses !== null) {
    const used = await tx.select({ id: booking.id }).from(booking)
      .where(and(eq(booking.discountCodeId, found.id), ne(booking.status, 'cancelled')));
    if (used.length >= found.maxUses) throw new BookingError('That code has been used up');
  }
  const off = found.percent !== null ? Math.round((gross * found.percent) / 100) : found.amountCents!;
  return { id: found.id, code: found.code, off: Math.min(off, gross) };
}

export type Choice = { code?: string; useCredit?: boolean; userId?: string; addons?: string[] };

/** What is left to pay on a booking with the chosen discount and credit. Always worked out on the server. */
export async function quote(tx: Tx, v: Venue, b: typeof booking.$inferSelect, choice: Choice, now: Date, lock = false) {
  const gross = b.priceCents + b.discountCents;
  let discount: { id: string; code: string; off: number } | undefined;
  let codeError: string | undefined;
  if (choice.code?.trim()) {
    try {
      discount = await codeDiscount(tx, v, choice.code, gross, now, lock);
    } catch (error) {
      if (!(error instanceof BookingError)) throw error;
      codeError = error.message;
    }
  }
  // Only one discount: member or code, whichever takes off more
  let member = await memberBenefit(tx, v, b, gross, lock);
  if (member && discount && discount.off > member.off) member = undefined;
  if (member) discount = undefined;
  const off = member?.off ?? discount?.off ?? 0;
  const price = gross - off;
  // Credit is personal: only the person who booked can use it, signed in
  const mine = choice.userId === b.userId
    ? (await balances(tx, b.userId, now, lock)).filter((c) => covers(c.resourceIds, b.resourceId)) : [];
  const available = mine.reduce((sum, c) => sum + c.balance, 0);
  const uses: { creditId: string; cents: number }[] = [];
  let left = choice.useCredit ? price : 0;
  for (const c of mine) {
    const cents = Math.min(left, c.balance);
    if (cents > 0) uses.push({ creditId: c.id, cents });
    left -= cents;
  }
  const fromCredit = uses.reduce((sum, u) => sum + u.cents, 0);
  // Extras are charged separately: no discounts or credit
  const offered = await tx.select().from(addon).where(eq(addon.active, true)).orderBy(asc(addon.name));
  const items = offered.filter((a) => choice.addons?.includes(a.id));
  const extras = items.reduce((sum, a) => sum + a.priceCents, 0);
  return { gross, discount, member, codeError, price, available, uses, fromCredit, offered, items, due: price - fromCredit + extras };
}

export type Quote = Awaited<ReturnType<typeof quote>>;

/** Credit spent on a booking, per pack. */
export async function spentOn(tx: Tx, bookingId: string) {
  const rows = await tx.select({ creditId: creditEntry.creditId, cents: sql<number>`(-sum(${creditEntry.deltaCents}))::int` })
    .from(creditEntry).where(eq(creditEntry.bookingId, bookingId)).groupBy(creditEntry.creditId);
  return rows.filter((r) => r.cents > 0);
}

/** Returns to credit what was spent on a booking. */
export async function giveBack(tx: Tx, venueId: string, bookingId: string) {
  const spent = await spentOn(tx, bookingId);
  if (spent.length) {
    await tx.insert(creditEntry).values(spent.map((s) => ({ venueId, creditId: s.creditId, bookingId, deltaCents: s.cents })));
  }
  return spent.reduce((sum, s) => sum + s.cents, 0);
}

/** Moves the spend to another booking, waiving `less` cents. Returns what was left unspent. */
export async function takeFor(tx: Tx, venueId: string, spent: { creditId: string; cents: number }[], bookingId: string, resourceId: string, less = 0) {
  let skip = less;
  for (const s of spent) {
    const [found] = await tx.select().from(credit).where(eq(credit.id, s.creditId)).for('update');
    if (!covers(found.resourceIds, resourceId)) throw new BookingError('Your {name} is not valid for that simulator', { name: found.name });
    const forgiven = Math.min(skip, s.cents);
    skip -= forgiven;
    if (s.cents > forgiven) {
      await tx.insert(creditEntry).values({ venueId, creditId: s.creditId, bookingId, deltaCents: forgiven - s.cents });
    }
  }
  return less - skip;
}

export function packsOnSale(v: Venue) {
  return withVenue(v.id, (tx) => tx.select().from(creditPack).where(eq(creditPack.active, true)).orderBy(asc(creditPack.priceCents)));
}

async function charge(tx: Tx, v: Venue, creditId: string, cents: number) {
  const [{ id }] = await tx.insert(payment).values({ venueId: v.id, creditId, method: 'online', status: 'pending', amountCents: cents })
    .returning({ id: payment.id });
  return id;
}

/** Where players pay at the venue, packs are sold at the desk and no gift cards online. */
function onlineOnly(v: Venue) {
  if (paysAtVenue(v)) throw new BookingError('Payments here are made at the venue');
}

/** A pack has no credit until it is paid for. */
export function buyPack(v: Venue, userId: string, packId: string) {
  onlineOnly(v);
  return withVenue(v.id, async (tx) => {
    const [pack] = await tx.select().from(creditPack).where(and(eq(creditPack.id, packId), eq(creditPack.active, true)));
    if (!pack) throw new BookingError('That pack is no longer on sale');
    const [{ id }] = await tx.insert(credit).values({
      venueId: v.id, kind: 'pack', name: pack.name, buyerId: userId, ownerId: userId,
      valueCents: pack.creditCents, resourceIds: pack.resourceIds, validDays: pack.validDays,
    }).returning({ id: credit.id });
    return { paymentId: await charge(tx, v, id, pack.priceCents) };
  });
}

// No 0, O, 1 or I so it can be read out loud
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export function buyGift(v: Venue, userId: string, cents: number) {
  onlineOnly(v);
  return withVenue(v.id, async (tx) => {
    if (!Number.isInteger(cents) || cents < GIFT_MIN || cents > GIFT_MAX) {
      throw new BookingError('The amount has to be between {min} and {max}', { min: euros(GIFT_MIN), max: euros(GIFT_MAX) });
    }
    const code = newCode();
    const [{ id }] = await tx.insert(credit).values({
      venueId: v.id, kind: 'gift', name: 'Gift card', buyerId: userId, code, valueCents: cents, validDays: GIFT_DAYS,
    }).returning({ id: credit.id });
    return { code, paymentId: await charge(tx, v, id, cents) };
  });
}

/** Once paid, the credit exists and its expiry clock starts. */
export async function activate(tx: Tx, v: Venue, creditId: string, now: Date) {
  const [found] = await tx.select().from(credit).where(and(eq(credit.id, creditId), isNull(credit.activatedAt))).for('update');
  if (!found) return;
  await tx.update(credit).set({ activatedAt: now, expiresAt: new Date(now.getTime() + found.validDays * 86_400_000) })
    .where(eq(credit.id, creditId));
  await tx.insert(creditEntry).values({ venueId: v.id, creditId, deltaCents: found.valueCents });
  await tx.insert(auditLog).values({
    venueId: v.id, actorId: found.buyerId, action: found.kind === 'gift' ? 'Gift card sold' : 'Pack sold',
    detail: `${found.name}: ${euros(found.valueCents)} of credit`,
  });
}

export function redeem(v: Venue, userId: string, raw: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    const code = raw.replace(/[\s-]/g, '').toUpperCase();
    const [done] = await tx.update(credit).set({ ownerId: userId })
      .where(and(eq(credit.code, code), isNull(credit.ownerId), sql`${credit.activatedAt} is not null`, sql`${credit.expiresAt} > ${now.toISOString()}`))
      .returning({ valueCents: credit.valueCents });
    if (!done) throw new BookingError('That code is not valid or has already been redeemed');
    return done.valueCents;
  });
}

/** Gift cards they have bought and paid for: they need the code to give it to someone. */
export function giftsBought(v: Venue, userId: string) {
  return withVenue(v.id, (tx) =>
    tx.select({ id: credit.id, code: credit.code, valueCents: credit.valueCents, ownerId: credit.ownerId, expiresAt: credit.expiresAt, balance })
      .from(credit).innerJoin(payment, eq(payment.creditId, credit.id))
      .where(and(eq(credit.buyerId, userId), eq(credit.kind, 'gift'), eq(payment.status, 'paid'), sql`${credit.activatedAt} is not null`))
      .orderBy(asc(credit.createdAt)));
}
