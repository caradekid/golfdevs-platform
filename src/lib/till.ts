/** The day's money: what is still to collect and what has come in. */
import { and, asc, eq, gt, gte, inArray, lt, or } from 'drizzle-orm';
import { booking, bookingItem, credit, eventSignup, membership, payment, resource, user } from '@/db/schema';
import { release, type Venue } from './bookings';
import { debts, named } from './clients';
import { bill } from './membership';
import { as, team } from './staff';
import { addDays, zonedToUtc } from './time';

export type How = 'cash' | 'card' | 'venue' | 'online';
export type Line = {
  id: string; at: Date; name: string; email: string; cents: number;
  kind: 'booking' | 'fee' | 'pack' | 'event' | 'extra'; extra?: string; simulator?: string; bookingId?: string; bookingAt?: Date;
  how?: How; refunded?: boolean;
};

export function dayTill(v: Venue, actorId: string, day: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    await bill(tx, v, now);
    const from = zonedToUtc(day, 0, v.timezone);
    const to = zonedToUtc(addDays(day, 1), 0, v.timezone);

    const rows = () => tx.select({
      payment, bookingId: booking.id, bookingAt: booking.startsAt, bookingBy: booking.userId, cancelled: booking.status,
      simulator: resource.name, memberId: membership.userId, ownerId: credit.ownerId, signupBy: eventSignup.userId, extra: bookingItem.name,
    }).from(payment)
      .leftJoin(bookingItem, eq(bookingItem.id, payment.itemId))
      .leftJoin(booking, or(eq(booking.id, payment.bookingId), eq(booking.id, bookingItem.bookingId))).leftJoin(resource, eq(resource.id, booking.resourceId))
      .leftJoin(membership, eq(membership.id, payment.membershipId)).leftJoin(credit, eq(credit.id, payment.creditId))
      .leftJoin(eventSignup, eq(eventSignup.id, payment.signupId));

    const owed = await debts(tx);
    // What was already left unpaid before the day on screen (and, for a day ahead, before now)
    const before = from < now ? from : now;
    const dueNow = owed.filter((d) => d.at >= from && d.at < to);
    const pendingIds = dueNow.filter((d) => d.kind !== 'booking').map((d) => d.id);
    const dueAt = new Map(dueNow.map((d) => [d.id, d.at]));
    const bookingIds = dueNow.filter((d) => d.kind === 'booking').map((d) => d.id);
    const due = [
      ...(bookingIds.length ? await rows().where(and(inArray(payment.bookingId, bookingIds), eq(payment.status, 'pending'))) : []),
      ...(pendingIds.length ? await rows().where(inArray(payment.id, pendingIds)) : []),
    ];
    const paid = await rows().where(and(gte(payment.paidAt, from), lt(payment.paidAt, to), inArray(payment.status, ['paid', 'refunded']), gt(payment.amountCents, 0)))
      .orderBy(asc(payment.paidAt));

    type Row = (typeof paid)[number];
    const who = (r: Row) => r.bookingBy ?? r.memberId ?? r.ownerId ?? r.signupBy;
    const ids = [...due, ...paid].map(who).filter((id): id is string => !!id);
    const people = ids.length ? await tx.select({ id: user.id, name: user.name, email: user.email }).from(user).where(inArray(user.id, ids)) : [];
    const line = (r: Row, at: Date): Line => {
      const person = named(people.find((p) => p.id === who(r)) ?? { id: '', name: '', email: '' });
      const p = r.payment;
      return {
        id: p.id, at, name: person.name, email: person.email, cents: p.amountCents - p.refundedCents,
        extra: r.extra ?? undefined,
        kind: p.itemId ? 'extra' : p.membershipId ? 'fee' : p.creditId ? 'pack' : p.signupId ? 'event' : 'booking',
        simulator: r.simulator ?? undefined,
        bookingId: r.cancelled === 'cancelled' ? undefined : r.bookingId ?? undefined,
        bookingAt: r.bookingAt ?? undefined,
      };
    };

    return {
      due: due.map((r) => line(r, r.bookingAt ?? dueAt.get(r.payment.id)!)).sort((a, b) => a.at.getTime() - b.at.getTime()),
      paid: paid.map((r) => ({
        ...line(r, r.payment.paidAt!),
        how: (r.payment.method === 'online' ? 'online' : r.payment.tender ?? 'venue') as How,
        refunded: r.payment.refundedCents > 0,
      })),
      earlierCents: owed.filter((d) => d.at < before).reduce((sum, d) => sum + d.cents, 0),
    };
  });
}
