import { and, eq } from 'drizzle-orm';
import { auditLog, booking, bookingItem, credit, creditEntry, event, eventSignup, membership, membershipPlan, payment, resource, user } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { BookingError, release, type Venue } from './bookings';
import { activate, quote, type Choice } from './credit';
import { start } from './membership';
import { simulatedPayments } from './env';
import { euros } from './time';

/**
 * For now payment is fake. Once Stripe is connected, its payment webhook will call `settle`,
 * which already copes with receiving the same notice several times.
 */
export { simulatedPayments };

/** A charge is for a booking, a credit purchase, a fee or a sign-up. */
async function find(tx: Tx, paymentId: string) {
  const [row] = await tx.select().from(payment).where(eq(payment.id, paymentId));
  if (!row) throw new BookingError('We could not find that payment');
  if (row.creditId) {
    const [found] = await tx.select({ credit, email: user.email }).from(credit)
      .innerJoin(user, eq(user.id, credit.buyerId)).where(eq(credit.id, row.creditId));
    return { payment: row, ...found, items: [], booking: undefined, simName: undefined, plan: undefined, signup: undefined, event: undefined };
  }
  if (row.membershipId) {
    const [found] = await tx.select({ membership, plan: membershipPlan, email: user.email }).from(membership)
      .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId)).innerJoin(user, eq(user.id, membership.userId))
      .where(eq(membership.id, row.membershipId));
    return { payment: row, ...found, items: [], booking: undefined, simName: undefined, credit: undefined, signup: undefined, event: undefined };
  }
  if (row.signupId) {
    const [found] = await tx.select({ signup: eventSignup, event, email: user.email }).from(eventSignup)
      .innerJoin(event, eq(event.id, eventSignup.eventId)).innerJoin(user, eq(user.id, eventSignup.userId))
      .where(eq(eventSignup.id, row.signupId));
    return { payment: row, ...found, items: [], booking: undefined, simName: undefined, credit: undefined, plan: undefined };
  }
  const [found] = await tx.select({ booking, simName: resource.name, email: user.email }).from(booking)
    .innerJoin(resource, eq(resource.id, booking.resourceId)).innerJoin(user, eq(user.id, booking.userId))
    .where(eq(booking.id, row.bookingId!));
  const items = await tx.select().from(bookingItem).where(eq(bookingItem.bookingId, row.bookingId!));
  return { payment: row, ...found, items, credit: undefined, plan: undefined, signup: undefined, event: undefined };
}

export function paymentDetail(v: Venue, paymentId: string, now = new Date(), choice: Choice = {}) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const found = await find(tx, paymentId);
    const open = found.booking && found.payment.status === 'pending';
    return { ...found, quote: open ? await quote(tx, v, found.booking, choice, now) : undefined! };
  });
}

/**
 * `expected`: what the player saw on screen, or what was charged. If the total of a booking has changed, nothing is charged.
 * With 0 nothing at all is confirmed unless it is free.
 */
export function settle(v: Venue, paymentId: string, now = new Date(), choice: Choice = {}, expected?: number, intent?: string, subscription?: string) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const seen = await find(tx, paymentId);
    // Lock what is being paid so it cannot be cancelled, expire or be paid twice meanwhile
    if (seen.booking) await tx.select({ id: booking.id }).from(booking).where(eq(booking.id, seen.booking.id)).for('update');
    else if (seen.credit) await tx.select({ id: credit.id }).from(credit).where(eq(credit.id, seen.credit.id)).for('update');
    else if (seen.signup) await tx.select({ id: eventSignup.id }).from(eventSignup).where(eq(eventSignup.id, seen.signup.id)).for('update');
    else await tx.select({ id: membership.id }).from(membership).where(eq(membership.id, seen.payment.membershipId!)).for('update');
    const found = await find(tx, paymentId);
    if (found.payment.status === 'paid' || found.payment.status === 'refunded') return { ...found, result: 'already' as const };
    if (found.payment.status === 'void' || found.booking?.status === 'cancelled' || found.signup?.status === 'cancelled') return { ...found, result: 'expired' as const };

    let amount = found.payment.amountCents;
    if (expected === 0 && !found.booking && amount !== 0) throw new BookingError('The total has changed: check it before paying');
    if (found.booking) {
      const q = await quote(tx, v, found.booking, choice, now, true);
      if (q.codeError) throw new BookingError(q.codeError);
      amount = q.due;
      if (expected !== undefined && expected !== amount) throw new BookingError('The total has changed: check it before paying');
      await tx.update(booking).set({
        status: 'confirmed', holdExpiresAt: null,
        priceCents: q.price, discountCents: q.gross - q.price, discountCodeId: q.discount?.id ?? null,
        membershipId: q.member?.membershipId ?? null, includedMinutes: q.member?.minutes ?? 0,
      }).where(eq(booking.id, found.booking.id));
      if (q.items.length) {
        await tx.insert(bookingItem).values(q.items.map((a) => ({ venueId: v.id, bookingId: found.booking.id, addonId: a.id, name: a.name, priceCents: a.priceCents })));
      }
      if (q.uses.length) {
        await tx.insert(creditEntry).values(q.uses.map((u) => ({
          venueId: v.id, creditId: u.creditId, bookingId: found.booking.id, deltaCents: -u.cents,
        })));
      }
      const extras = [q.items.length && q.items.map((a) => a.name).join(', '), q.discount && `code ${q.discount.code}`, q.fromCredit && `${euros(q.fromCredit)} of credit`].filter(Boolean);
      await tx.insert(auditLog).values({
        venueId: v.id, actorId: found.booking.userId, action: 'Payment received',
        detail: `${euros(amount)}${extras.length ? ` + ${extras.join(' + ')}` : ''} (${found.email})`,
      });
    } else if (found.credit) {
      await activate(tx, v, found.credit.id, now);
    } else if (found.signup) {
      await tx.update(eventSignup).set({ status: 'confirmed', holdExpiresAt: null }).where(eq(eventSignup.id, found.signup.id));
      await tx.insert(auditLog).values({
        venueId: v.id, actorId: found.signup.userId, action: 'Sign-up paid',
        detail: `${found.event.name}: ${euros(amount)} (${found.email})`,
      });
    } else {
      await start(tx, v, paymentId, now, subscription);
    }
    const [done] = await tx.update(payment).set({ status: 'paid', paidAt: now, amountCents: amount, stripeIntent: intent })
      .where(and(eq(payment.id, paymentId), eq(payment.status, 'pending'))).returning();
    return { ...found, payment: done, result: 'paid' as const, wasHold: found.booking?.status === 'pending' };
  });
}
