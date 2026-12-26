import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt, inArray, lt, ne } from 'drizzle-orm';
import { booking, resource } from '@/db/schema';
import { BookingError, cancelIn, insert, locked, release, type Tender, type Venue } from './bookings';
import { accountFor, as, log, team, whole } from './staff';
import { addDays, zonedToUtc } from './time';

type Series = { resourceIds: string[]; day: string; startMin: number; slots: number; players: number; weeks: number };

/** Several simulators at once and/or the same time over several weeks, for one customer. All or nothing. */
export async function staffSeries(v: Venue, actorId: string, customer: { email: string; name: string }, req: Series, now = new Date(), pay: 'venue' | 'link' = 'venue', tender?: Tender) {
  const account = await as(v, actorId, team, (tx) => accountFor(tx, customer.email, customer.name));
  return locked(v, account.id, async (tx) => {
    await release(tx, now);
    if (!req.resourceIds.length) throw new BookingError('Tick at least one simulator');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.day)) throw new BookingError('Choose a day');
    const weeks = whole(req.weeks, 1, 26, 'Weeks');
    const slots = whole(req.slots, 1, 48, 'Length in slots');
    const startMin = whole(req.startMin, 0, 1439, 'Time');
    if (req.resourceIds.length * weeks < 2) throw new BookingError('For a single booking, use the calendar');
    const days = Array.from({ length: weeks }, (_, i) => addDays(req.day, 7 * i));

    // All clashes are checked first, to report them together
    const clashes = [];
    for (const day of days) {
      const from = zonedToUtc(day, startMin, v.timezone);
      const to = zonedToUtc(day, startMin + slots * v.slotMinutes, v.timezone);
      const hits = await tx.select({ sim: resource.name }).from(booking).innerJoin(resource, eq(resource.id, booking.resourceId))
        .where(and(inArray(booking.resourceId, req.resourceIds), ne(booking.status, 'cancelled'), lt(booking.startsAt, to), gt(booking.endsAt, from)))
        .orderBy(asc(resource.sortOrder));
      clashes.push(...hits.map((h) => `${h.sim} on ${day.split('-').reverse().join('/')}`));
    }
    if (clashes.length) throw new BookingError('Already booked: {list}. Nothing has been booked', { list: clashes.join('; ') });

    const seriesId = randomUUID();
    const made = [];
    for (const day of days) {
      for (const resourceId of req.resourceIds) {
        const one = await insert(tx, v, account.id, actorId, { resourceId, day, startMin, slots, players: req.players }, now, { staff: true, pay, tender })
          .catch((error) => {
            if (error instanceof BookingError) throw new BookingError(`{day}: ${error.english}. Nothing has been booked`, { ...error.vars, day: day.split('-').reverse().join('/') });
            throw error;
          });
        await tx.update(booking).set({ seriesId }).where(eq(booking.id, one.id));
        made.push(one);
      }
    }
    await log(tx, v, actorId, 'Group or series booking', `${made.length} bookings (${account.email})`);
    return made;
  });
}

/** Cancels those not yet started, refunding what was paid. */
export function cancelSeries(v: Venue, actorId: string, seriesId: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    const rows = await tx.select({ id: booking.id }).from(booking)
      .where(and(eq(booking.seriesId, seriesId), ne(booking.status, 'cancelled'), gt(booking.startsAt, now)));
    if (!rows.length) throw new BookingError('There are no bookings left to cancel in this series');
    const done = { email: '', count: rows.length, refunded: 0, credited: 0 };
    for (const { id } of rows) {
      const one = await cancelIn(tx, v, actorId, id, now, { staff: true, refund: true });
      done.email = one.email;
      done.refunded += one.refunded;
      done.credited += one.credited;
    }
    return done;
  });
}
