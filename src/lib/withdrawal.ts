/**
 * The 14-day right of withdrawal for what was bought online: subscriptions, packs and gift cards. Bookings and events
 * have a date, so they have none. What has not been used is refunded.
 */
import { and, eq, gt, gte, sql } from 'drizzle-orm';
import { auditLog, booking, credit, creditEntry, membership, membershipPlan, payment, user } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { BookingError, type Venue } from './bookings';
import { stripeKey } from './env';
import { periodFor, usedMinutes } from './membership';
import { stripe, StripeError } from './stripe';
import { addDays, dayIn, euros, zonedToUtc } from './time';

export const WITHDRAWAL_DAYS = 14;

export type Purchase = {
  paymentId: string; kind: 'subscription' | 'pack' | 'gift'; name: string;
  paidCents: number; refundCents: number; paidAt: Date; until: string;
  creditId?: string; unspentCents?: number; membershipId?: string;
};

/** The last day it can be done, in the venue's time: 14 full days after the day it was paid. */
const lastDay = (v: Venue, paidAt: Date) => addDays(dayIn(paidAt, v.timezone), WITHDRAWAL_DAYS);

async function find(tx: Tx, v: Venue, userId: string, now: Date): Promise<Purchase[]> {
  const since = zonedToUtc(addDays(dayIn(now, v.timezone), -WITHDRAWAL_DAYS), 0, v.timezone);
  const online = and(eq(payment.method, 'online'), eq(payment.status, 'paid'), gte(payment.paidAt, since), gt(payment.amountCents, 0));
  const found: Purchase[] = [];

  const credits = await tx.select({ payment, credit }).from(payment).innerJoin(credit, eq(credit.id, payment.creditId))
    .where(and(online, eq(credit.buyerId, userId)));
  for (const { payment: p, credit: c } of credits) {
    const [{ balance }] = await tx.select({ balance: sql<number>`coalesce(sum(${creditEntry.deltaCents}), 0)::int` })
      .from(creditEntry).where(eq(creditEntry.creditId, c.id));
    const refundCents = Math.round((p.amountCents * Math.min(balance, c.valueCents)) / c.valueCents);
    if (refundCents <= 0) continue;
    found.push({ paymentId: p.id, kind: c.kind, name: c.name, paidCents: p.amountCents, refundCents, paidAt: p.paidAt!, until: lastDay(v, p.paidAt!), creditId: c.id, unspentCents: balance });
  }

  // Only the first fee: a later month is not a new contract
  const fees = await tx.select({ payment, membership, plan: membershipPlan }).from(payment)
    .innerJoin(membership, eq(membership.id, payment.membershipId)).innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .where(and(online, eq(membership.userId, userId), eq(payment.periodStart, membership.startedAt)));
  for (const { payment: p, membership: m, plan } of fees) {
    // Whichever is further gone: the month, or the hours that come with it
    const { from, to } = periodFor(m.startedAt!, m.startedAt!);
    const time = Math.min(1, Math.max(0, (now.getTime() - from.getTime()) / (to.getTime() - from.getTime())));
    const hours = plan.includedMinutes ? Math.min(1, (await usedMinutes(tx, m.id, from, to)) / plan.includedMinutes) : 0;
    const refundCents = Math.round(p.amountCents * (1 - Math.max(time, hours)));
    found.push({ paymentId: p.id, kind: 'subscription', name: plan.name, paidCents: p.amountCents, refundCents, paidAt: p.paidAt!, until: lastDay(v, p.paidAt!), membershipId: m.id });
  }
  return found.sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());
}

export const withdrawable = (v: Venue, userId: string, now = new Date()) => withVenue(v.id, (tx) => find(tx, v, userId, now));

/** Ends the purchase and records the refund; `syncRefunds` then sends it to the card. */
export function withdraw(v: Venue, userId: string, paymentId: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    // Locked first, so that two clicks or a booking being paid with it cannot spend what is being refunded
    await tx.select({ id: payment.id }).from(payment).where(eq(payment.id, paymentId)).for('update');
    const [before] = (await find(tx, v, userId, now)).filter((p) => p.paymentId === paymentId);
    if (!before) throw new BookingError('That purchase can no longer be withdrawn from');
    if (before.creditId) await tx.select({ id: credit.id }).from(credit).where(eq(credit.id, before.creditId)).for('update');
    if (before.membershipId) await tx.select({ id: membership.id }).from(membership).where(eq(membership.id, before.membershipId)).for('update');
    const found = (await find(tx, v, userId, now)).find((p) => p.paymentId === paymentId)!;

    await tx.update(payment).set({ status: 'refunded', refundedCents: found.refundCents }).where(eq(payment.id, paymentId));
    const [who] = await tx.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
    await tx.insert(auditLog).values({ venueId: v.id, actorId: userId, action: 'Purchase withdrawn', detail: `${found.name}: ${euros(found.refundCents)}` });

    let upcoming = 0;
    if (found.creditId) {
      // Credit later given back by cancelling a booking stays usable: that part was not refunded
      await tx.insert(creditEntry).values({ venueId: v.id, creditId: found.creditId, deltaCents: -found.unspentCents! });
      // A gift card nobody has redeemed yet must stop being redeemable
      await tx.update(credit).set({ ownerId: sql`coalesce(${credit.ownerId}, ${credit.buyerId})` }).where(eq(credit.id, found.creditId));
    } else {
      const [m] = await tx.select().from(membership).where(eq(membership.id, found.membershipId!));
      await tx.update(membership).set({ endsAt: now }).where(eq(membership.id, m.id));
      upcoming = (await tx.select({ id: booking.id }).from(booking)
        .where(and(eq(booking.membershipId, m.id), eq(booking.status, 'confirmed'), gte(booking.startsAt, now)))).length;
      // Last, so that if Stripe fails nothing is saved here either
      if (m.stripeSubscription && stripeKey()) {
        await stripe(`subscriptions/${m.stripeSubscription}`, undefined, { method: 'DELETE', account: m.stripeAccount }).catch((error) => {
          // Already ended in Stripe: nothing left to stop
          if (error instanceof StripeError && error.code === 'resource_missing') return;
          console.error('stripe', error);
          throw new BookingError('Couldn’t reach the payment provider. Try again in a moment.');
        });
      }
    }
    return { ...found, buyer: who, upcoming };
  });
}
