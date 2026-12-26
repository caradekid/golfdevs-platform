/** The waiting list: an email when a time that was full frees up. */
import { and, asc, eq, gt, lt, ne } from 'drizzle-orm';
import { booking, resource, user, waiting } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { BookingError, lastDay, release, type Venue } from './bookings';
import { safeMail, venueUrl, when } from './notify';
import { dayIn, zonedToUtc } from './time';

const MOST = 10; // times one player can wait for at once

export function joinWaiting(v: Venue, userId: string, day: string, startMin: number, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isInteger(startMin) || startMin < 0 || startMin >= 1440 || day > lastDay(v, now)) {
      throw new BookingError('That time cannot be booked');
    }
    const startsAt = zonedToUtc(day, startMin, v.timezone);
    if (startsAt <= now) throw new BookingError('That time cannot be booked');
    await tx.delete(waiting).where(and(eq(waiting.userId, userId), lt(waiting.startsAt, now)));
    const mine = await tx.select({ id: waiting.id }).from(waiting).where(eq(waiting.userId, userId));
    if (mine.length >= MOST) throw new BookingError('You can wait for up to {count} times at once', { count: MOST });
    await tx.insert(waiting).values({ venueId: v.id, userId, startsAt }).onConflictDoNothing();
  });
}

export function leaveWaiting(v: Venue, userId: string, day: string, startMin: number) {
  return withVenue(v.id, async (tx) => {
    await tx.delete(waiting).where(and(eq(waiting.userId, userId), eq(waiting.startsAt, zonedToUtc(day, startMin, v.timezone))));
  });
}

/** The times of a day this player is waiting for, as minutes on the venue's clock. */
export function waitingOn(v: Venue, userId: string, day: string) {
  return withVenue(v.id, async (tx) => {
    const list = await tx.select({ startsAt: waiting.startsAt }).from(waiting).where(eq(waiting.userId, userId));
    return list.filter((w) => dayIn(w.startsAt, v.timezone) === day).map((w) => {
      const [h, m] = w.startsAt.toLocaleTimeString('en-GB', { timeZone: v.timezone, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
      return h * 60 + m;
    });
  });
}

/** Called after a booking is cancelled or moved. Each player hears once, and whoever books first gets it. */
export async function tellWaiting(v: Venue, now = new Date()) {
  try {
    const found = await withVenue(v.id, async (tx) => {
      await release(tx, now);
      const list = await tx.select({ id: waiting.id, userId: waiting.userId, startsAt: waiting.startsAt, email: user.email })
        .from(waiting).innerJoin(user, eq(user.id, waiting.userId)).where(gt(waiting.startsAt, now)).orderBy(asc(waiting.createdAt));
      const sims = await tx.select({ id: resource.id }).from(resource).where(eq(resource.active, true));
      const due: typeof list = [];
      for (const w of list) {
        const end = new Date(w.startsAt.getTime() + v.slotMinutes * 60_000);
        const taken = await tx.select({ resourceId: booking.resourceId, userId: booking.userId }).from(booking)
          .where(and(ne(booking.status, 'cancelled'), lt(booking.startsAt, end), gt(booking.endsAt, w.startsAt)));
        const has = taken.some((b) => b.userId === w.userId);
        const free = sims.some((s) => !taken.some((b) => b.resourceId === s.id));
        if (!has && !free) continue;
        // Deleting is claiming it: two cancellations at once send one email
        const gone = await tx.delete(waiting).where(eq(waiting.id, w.id)).returning({ id: waiting.id });
        if (gone.length && !has) due.push(w);
      }
      return due;
    });
    for (const w of found) {
      await safeMail(w.email, (t) => ({
        subject: t('A time has freed up at {venue}', { venue: v.name }),
        venue: v.name, title: t('A time has freed up'), rows: [{ label: t('When'), value: when(v, w.startsAt, t.locale) }],
        text: [t('Whoever books it first gets it.')],
        button: { label: t('Book this time'), url: venueUrl(v, `?day=${dayIn(w.startsAt, v.timezone)}`) },
      }));
    }
  } catch (error) {
    // The cancellation is already done: a problem here must not show as one there
    console.error('waiting list', error);
  }
}
