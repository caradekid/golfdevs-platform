import { and, asc, eq, gt, gte, inArray, lt, ne, sql, or } from 'drizzle-orm';
import {
  booking, bookingItem, closure, credit, creditEntry, event, eventSignup, membership, membershipPlan,
  moneyEntry, openingHours, payment, resource, user,
} from '@/db/schema';
import type { Tx } from '@/db/tenant';
import type { Venue } from './bookings';
import { as, owner } from './staff';
import { addDays, dayIn, weekdayOf, zonedToUtc, contact } from './time';

export const CONCEPTS = ['Bookings', 'Packs', 'Gift cards', 'Subscriptions', 'Events and lessons'] as const;

/** `wanted` is "YYYY-MM"; if invalid, the current month. */
export function monthOf(v: Venue, wanted: string | undefined, now = new Date()) {
  const month = wanted && /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted) ? wanted : dayIn(now, v.timezone).slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  return {
    month, prev: shift(-1), next: shift(1), first: `${month}-01`, after: `${shift(1)}-01`,
    from: zonedToUtc(`${month}-01`, 0, v.timezone), to: zonedToUtc(`${shift(1)}-01`, 0, v.timezone),
  };
}

/** Charges and refunds in the period, with category and customer. Refunds are negative. */
async function movements(tx: Tx, from: Date, to: Date) {
  const rows = await tx.select({
    at: moneyEntry.at, kind: moneyEntry.kind, cents: moneyEntry.cents, method: moneyEntry.method,
    bookingId: payment.bookingId, itemId: payment.itemId, creditKind: credit.kind, creditName: credit.name, plan: membershipPlan.name,
    event: event.name, sim: resource.name, startsAt: booking.startsAt, email: user.email, name: user.name,
  }).from(moneyEntry)
    .innerJoin(payment, eq(payment.id, moneyEntry.paymentId))
    .leftJoin(bookingItem, eq(bookingItem.id, payment.itemId))
    .leftJoin(booking, or(eq(booking.id, payment.bookingId), eq(booking.id, bookingItem.bookingId)))
    .leftJoin(resource, eq(resource.id, booking.resourceId))
    .leftJoin(credit, eq(credit.id, payment.creditId))
    .leftJoin(membership, eq(membership.id, payment.membershipId))
    .leftJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .leftJoin(eventSignup, eq(eventSignup.id, payment.signupId))
    .leftJoin(event, eq(event.id, eventSignup.eventId))
    .leftJoin(user, sql`${user.id} = coalesce(${booking.userId}, ${credit.buyerId}, ${membership.userId}, ${eventSignup.userId})`)
    .where(and(gte(moneyEntry.at, from), lt(moneyEntry.at, to)))
    .orderBy(asc(moneyEntry.at));
  return rows.map((r) => ({
    ...r,
    signed: r.kind === 'refund' ? -r.cents : r.cents,
    concept: (r.bookingId || r.itemId ? 'Bookings' : r.creditKind === 'pack' ? 'Packs' : r.creditKind === 'gift' ? 'Gift cards'
      : r.plan ? 'Subscriptions' : 'Events and lessons') as (typeof CONCEPTS)[number],
    detail: r.sim ?? r.creditName ?? r.plan ?? r.event ?? '',
  }));
}

/** Running total of net revenue at the end of each day. */
function runningTotal(rows: { at: Date; signed: number }[], days: string[], timezone: string) {
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(dayIn(r.at, timezone), (byDay.get(dayIn(r.at, timezone)) ?? 0) + r.signed);
  let total = 0;
  return days.map((day) => (total += byDay.get(day) ?? 0));
}

const daysBetween = (first: string, until: string) => {
  const days = [];
  for (let d = first; d < until; d = addDays(d, 1)) days.push(d);
  return days;
};

/** Booked hours over open hours, using the current opening hours and active simulators. */
async function occupancy(tx: Tx, v: Venue, days: string[]) {
  const sims = await tx.select().from(resource).where(eq(resource.active, true)).orderBy(asc(resource.sortOrder));
  const hours = await tx.select().from(openingHours);
  const closed = new Set((await tx.select().from(closure)).map((c) => c.day));
  const taken = !days.length ? [] : await tx.select({ resourceId: booking.resourceId, startsAt: booking.startsAt, endsAt: booking.endsAt })
    .from(booking).where(and(eq(booking.status, 'confirmed'),
      lt(booking.startsAt, zonedToUtc(addDays(days.at(-1)!, 1), 0, v.timezone)), gt(booking.endsAt, zonedToUtc(days[0], 0, v.timezone))));

  const bySim = sims.map((s) => ({ id: s.id, name: s.name, open: 0, busy: 0 }));
  const heat = new Map<string, { open: number; busy: number }>(); // "weekday-hour"
  for (const day of days) {
    const weekday = weekdayOf(day);
    const today = hours.find((h) => h.weekday === weekday);
    if (!today || closed.has(day)) continue;
    for (let m = today.opensMin; m + v.slotMinutes <= today.closesMin; m += v.slotMinutes) {
      const start = zonedToUtc(day, m, v.timezone);
      const end = zonedToUtc(day, m + v.slotMinutes, v.timezone);
      const key = `${weekday}-${Math.floor(m / 60)}`;
      const cell = heat.get(key) ?? { open: 0, busy: 0 };
      heat.set(key, cell);
      for (const sim of bySim) {
        const busy = taken.some((b) => b.resourceId === sim.id && b.startsAt < end && b.endsAt > start);
        sim.open += v.slotMinutes;
        cell.open += 1;
        if (busy) { sim.busy += v.slotMinutes; cell.busy += 1; }
      }
    }
  }
  return { bySim, heat: Object.fromEntries(heat) };
}

export function report(v: Venue, actorId: string, month?: string, now = new Date()) {
  return as(v, actorId, owner, async (tx) => {
    const period = monthOf(v, month, now);
    const rows = await movements(tx, period.from, period.to);
    const sum = (list: typeof rows) => list.reduce((total, r) => total + r.signed, 0);
    const charged = sum(rows.filter((r) => r.kind === 'charge'));
    const refunded = Math.abs(sum(rows.filter((r) => r.kind === 'refund'))); // abs: avoids "-€0.00"

    // The current month is measured up to today; a future one in full (bookings already made)
    const today = dayIn(now, v.timezone);
    const until = today >= period.first && today < period.after ? addDays(today, 1) : period.after;
    const days = daysBetween(period.first, until);

    const bookings = await tx.select({ id: booking.id, status: booking.status }).from(booking)
      .where(and(gte(booking.startsAt, period.from), lt(booking.startsAt, period.to), sql`${booking.eventId} is null`));
    const sold = bookings.length
      ? await tx.select({ cents: bookingItem.priceCents }).from(bookingItem)
        .where(inArray(bookingItem.bookingId, bookings.filter((b) => b.status === 'confirmed').map((b) => b.id)))
      : [];

    const members = (await tx.select({ m: membership, price: membershipPlan.priceCents }).from(membership)
      .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId)).where(eq(membership.status, 'active')));
    const current = members.filter(({ m }) => !m.endsAt || m.endsAt > now);
    const inMonth = (date: Date | null) => !!date && date >= period.from && date < period.to;

    // Credit sold that customers can still spend
    const [{ owed }] = await tx.select({ owed: sql<number>`coalesce(sum(${creditEntry.deltaCents}), 0)::int` })
      .from(creditEntry).innerJoin(credit, eq(credit.id, creditEntry.creditId))
      .where(and(gt(credit.expiresAt, now), ne(credit.valueCents, 0)));

    const spenders = new Map<string, number>();
    for (const r of rows) {
      const who = r.email && contact(r.email, r.name ?? '');
      if (who) spenders.set(who, (spenders.get(who) ?? 0) + r.signed);
    }
    const before = await movements(tx, new Date(0), period.from);
    const earlier = new Set(before.map((r) => r.email));
    const previous = monthOf(v, period.prev, now);

    return {
      ...period,
      monthDays: daysBetween(period.first, period.after).length,
      daily: runningTotal(rows, days, v.timezone),
      previousDaily: runningTotal(before.filter((r) => r.at >= previous.from), daysBetween(previous.first, previous.after), v.timezone),
      untilToday: until !== period.after,
      charged, refunded, net: charged - refunded,
      byConcept: CONCEPTS.map((name) => ({ name, cents: sum(rows.filter((r) => r.concept === name)) })),
      byMethod: { online: sum(rows.filter((r) => r.method === 'online')), venue: sum(rows.filter((r) => r.method === 'venue')) },
      bookings: bookings.filter((b) => b.status === 'confirmed').length,
      cancelled: bookings.filter((b) => b.status === 'cancelled').length,
      extras: sold.reduce((total, i) => total + i.cents, 0),
      ...(await occupancy(tx, v, days)),
      members: {
        now: current.length,
        monthly: current.filter(({ m }) => !m.endsAt).reduce((total, c) => total + c.price, 0),
        joined: members.filter(({ m }) => inMonth(m.startedAt)).length,
        left: members.filter(({ m }) => inMonth(m.endsAt)).length,
      },
      owed,
      customers: {
        total: spenders.size,
        fresh: [...spenders.keys()].filter((e) => !earlier.has(e)).length,
        top: [...spenders].filter(([, cents]) => cents > 0).sort((a, b) => b[1] - a[1]).slice(0, 10),
      },
    };
  });
}

/** A cell starting with = + - @ would run as a formula when the file is opened. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
const amount = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
/** With ; and BOM so Excel with European settings opens it properly. */
const csv = (rows: string[][]) => '\ufeff' + rows.map((r) => r.join(';')).join('\r\n') + '\r\n';

export function exportCsv(v: Venue, actorId: string, kind: string, month?: string) {
  return as(v, actorId, owner, async (tx) => {
    const period = monthOf(v, month);
    const when = (date: Date) => date.toLocaleString('en-GB', { timeZone: v.timezone, dateStyle: 'short', timeStyle: 'short' });
    if (kind === 'bookings') {
      const list = await tx.select({
        id: booking.id, startsAt: booking.startsAt, endsAt: booking.endsAt, sim: resource.name, email: user.email, name: user.name,
        players: booking.players, priceCents: booking.priceCents, status: booking.status, event: event.name,
      }).from(booking).innerJoin(resource, eq(resource.id, booking.resourceId)).innerJoin(user, eq(user.id, booking.userId))
        .leftJoin(event, eq(event.id, booking.eventId))
        .where(and(gte(booking.startsAt, period.from), lt(booking.startsAt, period.to))).orderBy(asc(booking.startsAt));
      const items = list.length ? await tx.select().from(bookingItem).where(inArray(bookingItem.bookingId, list.map((b) => b.id))) : [];
      const state = { confirmed: 'confirmed', pending: 'unpaid', cancelled: 'cancelled' };
      return { month: period.month, text: csv([
        ['Start', 'End', 'Simulator', 'Customer', 'Players', 'Price', 'Extras', 'Status'],
        ...list.map((b) => [
          cell(when(b.startsAt)), cell(when(b.endsAt)), cell(b.sim), cell(b.event ? `Event: ${b.event}` : contact(b.email, b.name)), String(b.players),
          amount(b.priceCents), cell(items.filter((i) => i.bookingId === b.id).map((i) => i.name).join(', ')), state[b.status],
        ]),
      ]) };
    }
    const rows = await movements(tx, period.from, period.to);
    return { month: period.month, text: csv([
      ['Date', 'Type', 'Category', 'Detail', 'Customer', 'Payment method', 'Amount'],
      ...rows.map((r) => [
        cell(when(r.at)), r.kind === 'charge' ? 'charge' : 'refund', r.concept, cell(r.detail), cell(r.email ? contact(r.email, r.name ?? '') : ''),
        r.method === 'online' ? 'online' : 'at venue', amount(r.signed),
      ]),
    ]) };
  });
}
