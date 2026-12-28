import { and, asc, eq, gt, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import { booking, closure, event, eventSignup, payment, resource, user, venueMember } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { BookingError, canCancel, cancelIn, HOLD_MINUTES, release, type Venue } from './bookings';
import { covering } from './membership';
import { as, log, owner, team, whole } from './staff';
import { addDays, euros, zonedToUtc, contact } from './time';
import { paysAtVenue } from './env';

export type Event = typeof event.$inferSelect;

export const sessions = (v: Venue, e: Pick<Event, 'startDay' | 'startMin' | 'endMin' | 'weeks'>) =>
  Array.from({ length: e.weeks }, (_, i) => {
    const day = addDays(e.startDay, 7 * i);
    return { day, startsAt: zonedToUtc(day, e.startMin, v.timezone), endsAt: zonedToUtc(day, e.endMin, v.timezone) };
  });

type NewEvent = {
  name: string; description: string; priceCents: number; capacity: number; perSignup: number; membersOnly: boolean;
  location: string; instructor?: string; startDay: string; startMin: number; endMin: number; weeks: number; resourceIds: string[];
};

/** The fields a new event and an edited one share. */
function checked(input: Omit<NewEvent, 'perSignup'>) {
  if (!input.name.trim()) throw new BookingError('The event needs a name');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDay)) throw new BookingError('Choose a day');
  const startMin = whole(input.startMin, 0, 1439, 'From');
  return {
    name: input.name.trim(), description: input.description.trim(), location: input.location.trim() || null, instructor: input.instructor?.trim() || null,
    priceCents: whole(input.priceCents, 0, 1_000_000, 'Price in cents'),
    capacity: whole(input.capacity, 1, 500, 'Places'), membersOnly: input.membersOnly,
    startDay: input.startDay, startMin, endMin: whole(input.endMin, startMin + 1, 1440, 'To (minutes)'),
    weeks: whole(input.weeks, 1, 26, 'Weeks'), resourceIds: input.resourceIds.length ? input.resourceIds : null,
  };
}

/** Bookings on those simulators at those times, other than the event's own. */
async function clashing(tx: Tx, resourceIds: string[] | null, dates: ReturnType<typeof sessions>, own?: string) {
  const clashes = new Map<string, { startsAt: Date; eventId: string | null; sim: string; email: string; name: string }>();
  if (!resourceIds) return clashes;
  const closed = await tx.select().from(closure).where(inArray(closure.day, dates.map((d) => d.day)));
  if (closed.length) throw new BookingError('The venue is closed on {days}', { days: closed.map((c) => c.day).join(', ') });
  for (const d of dates) {
    const hits = await tx.select({ id: booking.id, startsAt: booking.startsAt, eventId: booking.eventId, sim: resource.name, email: user.email, name: user.name })
      .from(booking).innerJoin(resource, eq(resource.id, booking.resourceId)).innerJoin(user, eq(user.id, booking.userId))
      .where(and(inArray(booking.resourceId, resourceIds), ne(booking.status, 'cancelled'), lt(booking.startsAt, d.endsAt), gt(booking.endsAt, d.startsAt)));
    for (const hit of hits) if (!own || hit.eventId !== own) clashes.set(hit.id, hit);
  }
  return clashes;
}

const listed = (v: Venue, clashes: Awaited<ReturnType<typeof clashing>>) => [...clashes.values()].map((c) =>
  `${c.sim}, ${c.startsAt.toLocaleString('en-GB', { timeZone: v.timezone, dateStyle: 'short', timeStyle: 'short' })} (${contact(c.email, c.name)})`).join('; ');

/**
 * The event wins: clashing bookings are cancelled and refunded.
 * Without `force` nothing changes and the error lists them, so none are lost by accident.
 */
export function createEvent(v: Venue, actorId: string, input: NewEvent, force = false, now = new Date()) {
  return as(v, actorId, owner, async (tx) => {
    await release(tx, now);
    const values = { venueId: v.id, perSignup: input.perSignup === 2 ? 2 : 1, ...checked(input) };
    const dates = sessions(v, values);
    if (dates[0].startsAt <= now) throw new BookingError('The event has to start in the future');
    const clashes = await clashing(tx, values.resourceIds, dates);
    if ([...clashes.values()].some((c) => c.eventId)) throw new BookingError('It clashes with another event on those simulators');
    if (clashes.size && !force) {
      throw new BookingError('There are {count} bookings at those times: {list}. Tick the box to cancel them and create it again', { count: clashes.size, list: listed(v, clashes) });
    }
    const cancelled = [];
    for (const [id, c] of clashes) {
      const { refunded, credited } = await cancelIn(tx, v, actorId, id, now, { staff: true, refund: true });
      cancelled.push({ email: c.email, startsAt: c.startsAt, refunded, credited });
    }

    const [made] = await tx.insert(event).values(values).returning();
    const rows = (values.resourceIds ?? []).flatMap((resourceId) => dates.map((d) => ({
      venueId: v.id, resourceId, userId: actorId, eventId: made.id, startsAt: d.startsAt, endsAt: d.endsAt, players: 1, priceCents: 0,
    })));
    if (rows.length) await tx.insert(booking).values(rows);
    await log(tx, v, actorId, 'Event created', `${made.name}${cancelled.length ? `, ${cancelled.length} bookings cancelled` : ''}`);
    return { id: made.id, cancelled };
  }).catch((error) => {
    if (error?.cause?.code === '23P01') throw new BookingError('Someone has just booked at those times: try again');
    throw error;
  });
}

/**
 * Changes an event. A new price only applies to who signs up from now on. A new date or place is
 * returned with who is signed up, to tell them; bookings in the way are never cancelled here.
 */
export function updateEvent(v: Venue, actorId: string, eventId: string, input: Omit<NewEvent, 'perSignup'>, now = new Date()) {
  return as(v, actorId, owner, async (tx) => {
    await release(tx, now);
    const found = await lockEvent(tx, eventId);
    if (sessions(v, found).at(-1)!.endsAt <= now) throw new BookingError('That event has already finished');
    const values = checked(input);
    const signed = await live(tx, eventId);
    if (values.capacity < signed.length) throw new BookingError('There are already {count} signed up', { count: signed.length });

    const rescheduled = values.startDay !== found.startDay || values.startMin !== found.startMin || values.endMin !== found.endMin || values.weeks !== found.weeks;
    const moved = rescheduled || String([...(values.resourceIds ?? [])].sort()) !== String([...(found.resourceIds ?? [])].sort());
    if (moved) {
      if (sessions(v, found)[0].startsAt <= now) throw new BookingError('That event has already started: its dates cannot change');
      const dates = sessions(v, values);
      if (dates[0].startsAt <= now) throw new BookingError('The event has to start in the future');
      const clashes = await clashing(tx, values.resourceIds, dates, eventId);
      if (clashes.size) throw new BookingError('There are bookings at those times: {list}. Move or cancel them first', { list: listed(v, clashes) });
      await tx.update(booking).set({ status: 'cancelled', cancelledAt: now }).where(and(eq(booking.eventId, eventId), ne(booking.status, 'cancelled')));
      const rows = (values.resourceIds ?? []).flatMap((resourceId) => dates.map((d) => ({
        venueId: v.id, resourceId, userId: actorId, eventId, startsAt: d.startsAt, endsAt: d.endsAt, players: 1, priceCents: 0,
      })));
      if (rows.length) await tx.insert(booking).values(rows);
    }
    const [changed] = await tx.update(event).set(values).where(eq(event.id, eventId)).returning();
    await log(tx, v, actorId, 'Event changed', changed.name);
    return { event: changed, tell: rescheduled || changed.location !== found.location ? signed.map((r) => r.email) : [] };
  }).catch((error) => {
    if (error?.cause?.code === '23P01') throw new BookingError('Someone has just booked at those times: try again');
    throw error;
  });
}

/** Cancels sign-ups and refunds what was paid. */
async function drop(tx: Tx, rows: { id: string; email: string }[], name: string) {
  const gone = [];
  for (const row of rows) {
    await tx.update(eventSignup).set({ status: 'cancelled' }).where(eq(eventSignup.id, row.id));
    const [charge] = await tx.select().from(payment).where(eq(payment.signupId, row.id)).for('update');
    let refunded = 0;
    if (charge?.status === 'paid') {
      refunded = charge.amountCents - charge.refundedCents;
      await tx.update(payment).set({ status: 'refunded', refundedCents: charge.amountCents }).where(eq(payment.id, charge.id));
    } else if (charge?.status === 'pending') {
      await tx.update(payment).set({ status: 'void' }).where(eq(payment.id, charge.id));
    }
    gone.push({ email: row.email, event: name, refunded });
  }
  return gone;
}

const live = (tx: Tx, eventId: string) =>
  tx.select({ id: eventSignup.id, userId: eventSignup.userId, partnerName: eventSignup.partnerName, status: eventSignup.status, email: user.email, paymentId: payment.id, paymentStatus: payment.status })
    .from(eventSignup).innerJoin(user, eq(user.id, eventSignup.userId)).leftJoin(payment, eq(payment.signupId, eventSignup.id))
    .where(and(eq(eventSignup.eventId, eventId), ne(eventSignup.status, 'cancelled'))).orderBy(asc(eventSignup.createdAt));

/** Locks the event: nobody else signs up or cancels at the same time. */
async function lockEvent(tx: Tx, id: string) {
  const [found] = await tx.select().from(event).where(and(eq(event.id, id), eq(event.status, 'active'))).for('update');
  if (!found) throw new BookingError('That event is no longer available');
  return found;
}

export function cancelEvent(v: Venue, actorId: string, eventId: string, now = new Date()) {
  return as(v, actorId, owner, async (tx) => {
    await release(tx, now);
    const found = await lockEvent(tx, eventId);
    if (sessions(v, found).at(-1)!.endsAt <= now) throw new BookingError('That event has already finished');
    await tx.update(event).set({ status: 'cancelled' }).where(eq(event.id, eventId));
    await tx.update(booking).set({ status: 'cancelled', cancelledAt: now }).where(and(eq(booking.eventId, eventId), gt(booking.endsAt, now)));
    const gone = await drop(tx, await live(tx, eventId), found.name);
    await log(tx, v, actorId, 'Event cancelled', found.name);
    return gone;
  });
}

export function removeSignup(v: Venue, actorId: string, signupId: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    const [row] = await tx.select({ id: eventSignup.id, eventId: eventSignup.eventId, email: user.email }).from(eventSignup)
      .innerJoin(user, eq(user.id, eventSignup.userId)).where(and(eq(eventSignup.id, signupId), ne(eventSignup.status, 'cancelled')));
    if (!row) throw new BookingError('We could not find that sign-up');
    const found = await lockEvent(tx, row.eventId);
    const gone = await drop(tx, [row], found.name);
    await log(tx, v, actorId, 'Sign-up removed', `${found.name} (${row.email})`);
    return gone;
  });
}

export function signUp(v: Venue, userId: string, eventId: string, partner = '', now = new Date()) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const found = await lockEvent(tx, eventId);
    const start = sessions(v, found)[0].startsAt;
    if (start <= now) throw new BookingError('Sign-ups are closed');
    if (found.perSignup === 2 && !partner.trim()) throw new BookingError("Enter your partner's name");
    if (found.membersOnly && !(await covering(tx, userId, start, false))) throw new BookingError('This event is for subscribers only');
    const rows = await live(tx, eventId);
    const mine = rows.find((r) => r.userId === userId);
    if (mine?.status === 'pending') return { paymentId: mine.paymentId ?? undefined };
    if (mine) throw new BookingError('You are already signed up');
    if (rows.length >= found.capacity) throw new BookingError('There are no places left');

    const paid = found.priceCents > 0;
    const atVenue = paid && paysAtVenue(v);
    const held = paid && !atVenue;
    await tx.insert(venueMember).values({ venueId: v.id, userId, role: 'player' }).onConflictDoNothing();
    const [{ id }] = await tx.insert(eventSignup).values({
      venueId: v.id, eventId, userId, partnerName: found.perSignup === 2 ? partner.trim() : null,
      status: held ? 'pending' : 'confirmed', holdExpiresAt: held ? new Date(now.getTime() + HOLD_MINUTES * 60_000) : null,
    }).returning({ id: eventSignup.id });
    await log(tx, v, userId, 'Sign-up', found.name);
    if (!paid) return { paymentId: undefined };
    const [{ id: paymentId }] = await tx.insert(payment).values({
      venueId: v.id, signupId: id, method: atVenue ? 'venue' : 'online', status: 'pending', amountCents: found.priceCents,
    }).returning({ id: payment.id });
    // Owed at the venue: there is nothing to pay on the site
    return atVenue ? { paymentId: undefined, owed: { event: found.name, cents: found.priceCents } } : { paymentId };
  });
}

/** Collected at the desk. */
export function paySignup(v: Venue, actorId: string, paymentId: string, now = new Date(), tender?: 'cash' | 'card') {
  return as(v, actorId, team, async (tx) => {
    const [done] = await tx.update(payment).set({ status: 'paid', method: 'venue', paidAt: now, tender })
      .where(and(eq(payment.id, paymentId), isNotNull(payment.signupId), eq(payment.status, 'pending'))).returning();
    if (!done) throw new BookingError('There is nothing to collect for that sign-up');
    await log(tx, v, actorId, 'Collected at the venue', euros(done.amountCents));
  });
}

/** The player withdraws, with the same notice as for cancelling a booking. */
export function leave(v: Venue, userId: string, signupId: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const [row] = await tx.select({ id: eventSignup.id, eventId: eventSignup.eventId, status: eventSignup.status, email: user.email }).from(eventSignup)
      .innerJoin(user, eq(user.id, eventSignup.userId))
      .where(and(eq(eventSignup.id, signupId), eq(eventSignup.userId, userId), ne(eventSignup.status, 'cancelled')));
    if (!row) throw new BookingError('We could not find that sign-up');
    const found = await lockEvent(tx, row.eventId);
    if (row.status === 'confirmed' && !canCancel(v, sessions(v, found)[0].startsAt, now)) {
      throw new BookingError('You can only withdraw up to {hours} h before it starts', { hours: v.cancelNoticeHours });
    }
    const [gone] = await drop(tx, [row], found.name);
    await log(tx, v, userId, 'Withdrawn from event', found.name);
    return gone;
  });
}

/** Events not yet finished, with places left and your own sign-up. */
async function upcoming(tx: Tx, v: Venue, now: Date) {
  const rows = await tx.select().from(event).where(eq(event.status, 'active')).orderBy(asc(event.startDay), asc(event.startMin));
  const list = [];
  for (const e of rows) {
    const dates = sessions(v, e);
    if (dates.at(-1)!.endsAt > now) list.push({ ...e, open: dates[0].startsAt > now, signups: await live(tx, e.id) });
  }
  return list;
}

export function listEvents(v: Venue, userId?: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    await release(tx, now);
    const sims = await tx.select().from(resource);
    // For other sign-ups only the count is shown
    return (await upcoming(tx, v, now)).map(({ signups, ...e }) => ({
      ...e, left: Math.max(0, e.capacity - signups.length), mine: signups.find((s) => s.userId === userId),
      sims: sims.filter((s) => e.resourceIds?.includes(s.id)).map((s) => s.name),
    }));
  });
}

export function eventAdmin(v: Venue, actorId: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    return {
      events: await upcoming(tx, v, now),
      resources: await tx.select().from(resource).where(eq(resource.active, true)).orderBy(asc(resource.sortOrder)),
    };
  });
}
