import { and, asc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { auditLog, booking, bookingItem, closure, eventSignup, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { giveBack, spentOn, takeFor } from './credit';
import { memberBenefit } from './membership';
import { bookingCents, findRule, type PriceRule } from './pricing';
import { addDays, dayIn, euros, weekdayOf, zonedToUtc } from './time';
import { paysAtVenue } from './env';

/** Minutes a slot is held while the player pays. */
export const HOLD_MINUTES = 10;

export type Venue = typeof venue.$inferSelect;
export type Resource = typeof resource.$inferSelect;

/** Something the person can fix. The message is in English, with {names} for the values, so it can be translated. */
export class BookingError extends Error {
  constructor(readonly english: string, readonly vars?: Record<string, string | number>) {
    super(english.replace(/\{(\w+)\}/g, (all, name) => String(vars?.[name] ?? all)));
  }
}

export type Slot = { startMin: number; state: 'free' | 'busy' | 'past' | 'mine' | 'closed'; cents: number; rule: PriceRule | null };

export const lastDay = (v: Venue, now: Date) => addDays(dayIn(now, v.timezone), v.maxAdvanceDays);

/** Frees held slots that were not paid in time. Called before reading or writing bookings. */
export async function release(tx: Tx, now: Date) {
  const gone = await tx.update(booking).set({ status: 'cancelled', cancelledAt: now })
    .where(and(eq(booking.status, 'pending'), lt(booking.holdExpiresAt, now))).returning({ id: booking.id });
  if (gone.length) {
    await tx.update(payment).set({ status: 'void' })
      .where(and(inArray(payment.bookingId, gone.map((b) => b.id)), eq(payment.status, 'pending')));
  }
  const left = await tx.update(eventSignup).set({ status: 'cancelled' })
    .where(and(eq(eventSignup.status, 'pending'), lt(eventSignup.holdExpiresAt, now))).returning({ id: eventSignup.id });
  if (left.length) {
    await tx.update(payment).set({ status: 'void' })
      .where(and(inArray(payment.signupId, left.map((s) => s.id)), eq(payment.status, 'pending')));
  }
}

export async function dayData(tx: Tx, v: Venue, day: string) {
  const weekday = weekdayOf(day);
  const [hours] = await tx.select().from(openingHours).where(eq(openingHours.weekday, weekday));
  const [closed] = await tx.select().from(closure).where(eq(closure.day, day));
  const rules = await tx.select().from(priceRule);
  return { weekday, hours, closed, rules };
}

/** A day's grid. For other people's bookings, only that the slot is taken is shown. */
export function availability(v: Venue, day: string, userId?: string, moving?: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const { weekday, hours, closed, rules } = await dayData(tx, v, day);
    const resources = await tx.select().from(resource).where(eq(resource.active, true)).orderBy(asc(resource.sortOrder));
    if (!hours || closed) return { resources, slots: {} as Record<string, Slot[]>, closedReason: closed?.reason ?? 'Closed on this day' };

    const from = zonedToUtc(day, hours.opensMin, v.timezone);
    const to = zonedToUtc(day, hours.closesMin, v.timezone);
    const taken = (
      await tx.select({ id: booking.id, resourceId: booking.resourceId, userId: booking.userId, startsAt: booking.startsAt, endsAt: booking.endsAt, eventId: booking.eventId })
        .from(booking).where(and(ne(booking.status, 'cancelled'), lt(booking.startsAt, to), gt(booking.endsAt, from)))
    ).filter((b) => b.id !== moving);

    const slots: Record<string, Slot[]> = {};
    for (const r of resources) {
      slots[r.id] = [];
      for (let startMin = hours.opensMin; startMin + v.slotMinutes <= hours.closesMin; startMin += v.slotMinutes) {
        const start = zonedToUtc(day, startMin, v.timezone);
        const end = zonedToUtc(day, startMin + v.slotMinutes, v.timezone);
        const rule = findRule(rules, r.id, weekday, startMin);
        // On the grid: one slot for one person
        const cents = bookingCents([rule], { slotMinutes: v.slotMinutes, players: 1, perPlayer: r.priceMode === 'per_player' });
        const hit = taken.find((b) => b.resourceId === r.id && b.startsAt < end && b.endsAt > start);
        const state = hit ? (hit.userId === userId && !hit.eventId ? 'mine' : 'busy') : start <= now ? 'past' : cents === null ? 'closed' : 'free';
        slots[r.id].push({ startMin, state, cents: cents ?? 0, rule });
      }
    }
    return { resources, slots, closedReason: null };
  });
}

export type Request = { resourceId: string; day: string; startMin: number; slots: number; players: number };

const describe = (v: Venue, sim: string, startsAt: Date, who: string) =>
  `${sim}, ${startsAt.toLocaleString('en-GB', { timeZone: v.timezone, dateStyle: 'medium', timeStyle: 'short' })} (${who})`;

/**
 * How it is charged: `online` holds the slot until paid; `link` confirms it and leaves the charge pending;
 * `venue` is already collected at the venue; `keep` creates no charge because another booking's moves over.
 */
/** `later`: to be paid at the venue and not yet collected. */
export type Pay = 'online' | 'link' | 'venue' | 'later' | 'keep';

/** Cash or card, for what is collected at the desk. */
export type Tender = 'cash' | 'card';

/** `staff` = done by the venue team: no advance or booking limits, and a slot already under way is fine. */
async function insert(tx: Tx, v: Venue, userId: string, actorId: string, req: Request, now: Date, { staff, pay, tender }: { staff: boolean; pay: Pay; tender?: Tender }) {
  const today = dayIn(now, v.timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.day) || req.day < today) throw new BookingError('Choose a day from today onwards');
  if (!staff && req.day > lastDay(v, now)) {
    throw new BookingError('You can only book {days} days in advance', { days: v.maxAdvanceDays });
  }
  const [sim] = await tx.select().from(resource).where(eq(resource.id, req.resourceId));
  if (!sim?.active) throw new BookingError('That simulator does not exist');
  if (!Number.isInteger(req.players) || req.players < 1 || req.players > sim.capacity) {
    throw new BookingError('Players: between 1 and {max}', { max: sim.capacity });
  }
  const { weekday, hours, closed, rules } = await dayData(tx, v, req.day);
  const endMin = req.startMin + req.slots * v.slotMinutes;
  if (!hours || closed || !Number.isInteger(req.slots) || req.slots < 1 || req.startMin < hours.opensMin || endMin > hours.closesMin
    || (req.startMin - hours.opensMin) % v.slotMinutes !== 0) {
    throw new BookingError('That time is not available');
  }
  const startsAt = zonedToUtc(req.day, req.startMin, v.timezone);
  const endsAt = zonedToUtc(req.day, endMin, v.timezone);
  if ((staff ? endsAt : startsAt) <= now) throw new BookingError('That time has already passed');

  // The price is calculated here; the browser's is never accepted
  const applied = [];
  for (let m = req.startMin; m < endMin; m += v.slotMinutes) applied.push(findRule(rules, sim.id, weekday, m));
  const priceCents = bookingCents(applied, { slotMinutes: v.slotMinutes, players: req.players, perPlayer: sim.priceMode === 'per_player' });
  if (priceCents === null) throw new BookingError('{sim} has no price for that time', { sim: sim.name });

  const active = await tx.select({ id: booking.id }).from(booking)
    .where(and(eq(booking.userId, userId), isNull(booking.eventId), ne(booking.status, 'cancelled'), gt(booking.endsAt, now)));
  if (!staff && active.length >= v.maxActiveBookings) {
    throw new BookingError('You already have {count} active bookings, the most this venue allows', { count: v.maxActiveBookings });
  }

  await tx.insert(venueMember).values({ venueId: v.id, userId, role: 'player' }).onConflictDoNothing();
  const [created] = await tx.insert(booking)
    .values({
      venueId: v.id, resourceId: sim.id, userId, startsAt, endsAt, players: req.players, priceCents,
      ...(pay === 'online' && priceCents > 0 ? { status: 'pending' as const, holdExpiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000) } : {}),
    })
    .returning();
  let due = priceCents;
  const member = pay === 'venue' || pay === 'later' ? await memberBenefit(tx, v, created, priceCents, true) : undefined;
  if (member) {
    due = priceCents - member.off;
    await tx.update(booking)
      .set({ priceCents: due, discountCents: member.off, membershipId: member.membershipId, includedMinutes: member.minutes })
      .where(eq(booking.id, created.id));
  }
  let paymentId: string | undefined;
  if (pay !== 'keep' && priceCents > 0) {
    [{ id: paymentId }] = await tx.insert(payment).values({
      venueId: v.id, bookingId: created.id, amountCents: due,
      ...(pay === 'venue' ? { method: 'venue' as const, status: 'paid' as const, paidAt: now, tender }
        : { method: pay === 'later' ? 'venue' as const : 'online' as const, status: 'pending' as const }),
    }).returning({ id: payment.id });
  }
  const [who] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId));
  await tx.insert(auditLog).values({ venueId: v.id, actorId, action: 'Booking created', detail: describe(v, sim.name, startsAt, who.email) });
  return { ...created, priceCents: due, resourceName: sim.name, paymentId };
}

/** With `refund: false` the charge is left alone, to move it to another booking. */
async function cancelIn(tx: Tx, v: Venue, actorId: string, bookingId: string, now: Date, { staff, refund }: { staff: boolean; refund: boolean }) {
  const [found] = await tx.select({ booking, simName: resource.name, email: user.email }).from(booking)
    .innerJoin(resource, eq(resource.id, booking.resourceId)).innerJoin(user, eq(user.id, booking.userId))
    .where(and(eq(booking.id, bookingId), ne(booking.status, 'cancelled'), staff ? undefined : eq(booking.userId, actorId)));
  if (!found) throw new BookingError('We could not find that booking');
  if (found.booking.eventId) throw new BookingError('That slot belongs to an event: cancel the whole event');
  // An unpaid slot can always be released
  if (!staff && found.booking.status === 'confirmed' && !canCancel(v, found.booking.startsAt, now)) {
    throw new BookingError('You can only cancel or change up to {hours} h before', { hours: v.cancelNoticeHours });
  }
  // The status condition stops two simultaneous changes duplicating the booking
  const changed = await tx.update(booking).set({ status: 'cancelled', cancelledAt: now })
    .where(and(eq(booking.id, bookingId), eq(booking.status, found.booking.status))).returning({ id: booking.id });
  if (!changed.length) throw new BookingError('That booking has just changed');

  const [charge] = await tx.select().from(payment).where(eq(payment.bookingId, bookingId)).for('update');
  let refunded = 0; // to the card or at the venue
  let credited = 0; // back to credit
  if (refund && charge?.status === 'paid') {
    refunded = charge.amountCents - charge.refundedCents;
    await tx.update(payment).set({ status: 'refunded', refundedCents: charge.amountCents }).where(eq(payment.id, charge.id));
  } else if (refund && charge?.status === 'pending') {
    await tx.update(payment).set({ status: 'void' }).where(eq(payment.id, charge.id));
  }
  // Extras sold at the desk have their own charge
  let deskRefund = 0;
  if (refund) {
    credited = await giveBack(tx, v.id, bookingId);
    for (const extra of await ownCharges(tx, bookingId)) {
      deskRefund += extra.amountCents - extra.refundedCents;
      await tx.update(payment).set({ status: 'refunded', refundedCents: extra.amountCents }).where(eq(payment.id, extra.id));
    }
  }
  const money = [
    refunded ? `. Refund ${euros(refunded)} ${charge.method === 'venue' ? 'at the venue' : 'to the card'}` : '',
    credited ? `. ${euros(credited)} returned to credit` : '',
    deskRefund ? `. Refund ${euros(deskRefund)} for extras at the venue` : '',
  ].join('');
  await tx.insert(auditLog).values({
    venueId: v.id, actorId, action: 'Booking cancelled',
    detail: describe(v, found.simName, found.booking.startsAt, found.email) + money,
  });
  return { ...found, charge, refunded, credited, deskRefund };
}

/** Charges of extras sold apart from the booking's own. */
const ownCharges = async (tx: Tx, bookingId: string) =>
  (await tx.select({ payment }).from(payment).innerJoin(bookingItem, eq(bookingItem.id, payment.itemId))
    .where(and(eq(bookingItem.bookingId, bookingId), eq(payment.status, 'paid')))).map((r) => r.payment);

/** Moves a booking's charge to the one replacing it. */
export async function carry(tx: Tx, chargeId: string, bookingId: string, changes: { amountCents?: number; refundedCents?: number } = {}) {
  await tx.update(payment).set({ bookingId, ...changes }).where(eq(payment.id, chargeId));
}

export const canCancel = (v: Venue, startsAt: Date, now = new Date()) =>
  startsAt.getTime() - now.getTime() >= v.cancelNoticeHours * 3_600_000;

/** One transaction per player and venue at a time, so two clicks cannot bypass the booking limit. */
export function locked<T>(v: Venue, userId: string, work: (tx: Tx) => Promise<T>) {
  return withVenue(v.id, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${v.id + userId}))`);
    return work(tx);
  }).catch((error) => {
    if (error?.cause?.code === '23P01') throw new BookingError('Someone has just booked that slot');
    throw error;
  });
}

export { insert, cancelIn };

/**
 * Without `moving`, holds the slot until paid, or confirms it at venues where players pay on arrival.
 * With `moving`, changes that booking: if the new one fails, the old one stays as it was.
 */
export function book(v: Venue, userId: string, req: Request, moving?: string, now = new Date()) {
  return locked(v, userId, async (tx) => {
    await release(tx, now);
    if (!moving) return { ...(await insert(tx, v, userId, userId, req, now, { staff: false, pay: paysAtVenue(v) ? 'later' : 'online' })), refunded: 0, credited: 0 };

    const old = await cancelIn(tx, v, userId, moving, now, { staff: false, refund: false });
    if (old.booking.status === 'pending') throw new BookingError('Pay for the booking first, or cancel it');
    const made = await insert(tx, v, userId, userId, req, now, { staff: false, pay: 'keep' });

    // Prices are compared before discount; any discount is kept in the same proportion
    const before = old.booking.priceCents + old.booking.discountCents;
    const unpaid = old.charge?.status === 'pending';
    // Owed at the venue: benefits are already in the price, unlike a charge still to be paid online
    const atVenue = unpaid && old.charge?.method === 'venue';
    if (made.priceCents > before && !unpaid) {
      throw new BookingError('That slot costs {amount} more. Cancel this booking (you get a full refund) and book the new one', { amount: euros(made.priceCents - before) });
    }
    // Member benefits are recalculated for the new slot (it may fall in another month or off-band)
    const member = (!unpaid || atVenue) && old.booking.membershipId ? await memberBenefit(tx, v, made, made.priceCents, true) : undefined;
    const price = atVenue ? made.priceCents - (member?.off ?? 0) : unpaid || !before ? made.priceCents
      : old.booking.membershipId ? made.priceCents - (member?.off ?? 0)
        : Math.round((made.priceCents * old.booking.priceCents) / before);
    if (!unpaid && price > old.booking.priceCents) {
      throw new BookingError('With your benefits, that slot costs {amount} more. Cancel this booking and book the new one', { amount: euros(price - old.booking.priceCents) });
    }
    await tx.update(booking).set({
      priceCents: price, discountCents: made.priceCents - price, discountCodeId: unpaid ? null : old.booking.discountCodeId,
      membershipId: member?.membershipId ?? null, includedMinutes: member?.minutes ?? 0,
    }).where(eq(booking.id, made.id));

    // The difference goes back to the card first and the rest to credit
    const extra = unpaid ? 0 : old.booking.priceCents - price;
    const items = await tx.update(bookingItem).set({ bookingId: made.id }).where(eq(bookingItem.bookingId, old.booking.id)).returning();
    const apart = new Set((await ownCharges(tx, made.id)).map((p) => p.itemId));
    const extras = items.filter((i) => !apart.has(i.id)).reduce((sum, i) => sum + i.priceCents, 0);
    // Money paid for extras travels with the booking: not refunded when moved
    const card = old.charge ? Math.max(0, old.charge.amountCents - old.charge.refundedCents - extras) : 0;
    const refunded = unpaid ? 0 : Math.min(extra, card);
    const spent = await spentOn(tx, old.booking.id);
    await giveBack(tx, v.id, old.booking.id);
    const credited = await takeFor(tx, v.id, spent, made.id, made.resourceId, extra - refunded);
    if (old.charge) {
      await carry(tx, old.charge.id, made.id, unpaid ? { amountCents: price + extras } : { refundedCents: old.charge.refundedCents + refunded });
    }
    return { ...made, priceCents: price, paymentId: old.charge?.id, refunded, credited };
  });
}

export function cancel(v: Venue, userId: string, bookingId: string, now = new Date()) {
  return locked(v, userId, async (tx) => {
    await release(tx, now);
    return cancelIn(tx, v, userId, bookingId, now, { staff: false, refund: true });
  });
}

export function myBookings(v: Venue, userId: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const list = await tx.select({
      id: booking.id, startsAt: booking.startsAt, endsAt: booking.endsAt, players: booking.players, priceCents: booking.priceCents,
      status: booking.status, holdExpiresAt: booking.holdExpiresAt, resourceName: resource.name,
      paymentId: payment.id, paymentStatus: payment.status, method: payment.method,
    }).from(booking).innerJoin(resource, eq(resource.id, booking.resourceId)).leftJoin(payment, eq(payment.bookingId, booking.id))
      .where(and(eq(booking.userId, userId), isNull(booking.eventId), ne(booking.status, 'cancelled'), gt(booking.endsAt, now)))
      .orderBy(asc(booking.startsAt));
    const items = list.length ? await tx.select().from(bookingItem).where(inArray(bookingItem.bookingId, list.map((b) => b.id))) : [];
    return list.map((b) => ({ ...b, items: items.filter((i) => i.bookingId === b.id) }));
  });
}

export type DayLevel = 'low' | 'medium' | 'high' | 'unavailable';
export type DayLoad = { day: string; level: DayLevel; share: number; free: number };

export const levelOf = (taken: number, total: number): DayLevel =>
  !total ? 'unavailable' : taken / total < 0.35 ? 'low' : taken / total < 0.7 ? 'medium' : 'high';

/** How busy each day is, counting the slots that can still be booked. */
export function occupancy(v: Venue, days: string[], moving?: string, now = new Date()) {
  return withVenue(v.id, async (tx): Promise<DayLoad[]> => {
    await release(tx, now);
    const hours = await tx.select().from(openingHours);
    const closed = await tx.select().from(closure);
    const rules = await tx.select().from(priceRule);
    const resources = await tx.select().from(resource).where(eq(resource.active, true));
    const from = zonedToUtc(days[0], 0, v.timezone);
    const to = zonedToUtc(days[days.length - 1], 1440, v.timezone);
    const taken = (await tx.select({ id: booking.id, resourceId: booking.resourceId, startsAt: booking.startsAt, endsAt: booking.endsAt })
      .from(booking).where(and(ne(booking.status, 'cancelled'), lt(booking.startsAt, to), gt(booking.endsAt, from))))
      .filter((b) => b.id !== moving);

    return days.map((day) => {
      const weekday = weekdayOf(day);
      const open = hours.find((h) => h.weekday === weekday);
      let total = 0, busy = 0;
      if (open && !closed.some((c) => c.day === day)) {
        for (let startMin = open.opensMin; startMin + v.slotMinutes <= open.closesMin; startMin += v.slotMinutes) {
          const start = zonedToUtc(day, startMin, v.timezone);
          if (start <= now) continue;
          const end = zonedToUtc(day, startMin + v.slotMinutes, v.timezone);
          for (const r of resources) {
            const hit = taken.some((b) => b.resourceId === r.id && b.startsAt < end && b.endsAt > start);
            if (!hit && bookingCents([findRule(rules, r.id, weekday, startMin)], { slotMinutes: v.slotMinutes, players: 1, perPlayer: r.priceMode === 'per_player' }) === null) continue;
            total += 1;
            if (hit) busy += 1;
          }
        }
      }
      return { day, level: levelOf(busy, total), share: total ? busy / total : 1, free: total - busy };
    });
  });
}
