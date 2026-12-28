import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { report } from './analytics';
import { BookingError, type Venue } from './bookings';
import { calendar, team, type Role } from './staff';
import { dayIn, hhmm, zonedToUtc } from './time';

/** What an LLM can read on a person's behalf. No emails: they are not needed to run the diary. */

/** The venues where they are on the team, and in which role. */
export async function myVenues(userId: string) {
  const found: { venue: Venue; role: Role }[] = [];
  for (const v of await db.select().from(venue).orderBy(asc(venue.name))) {
    const [member] = await withVenue(v.id, (tx) =>
      tx.select({ role: venueMember.role }).from(venueMember).where(and(eq(venueMember.userId, userId), inArray(venueMember.role, team))));
    if (member) found.push({ venue: v, role: member.role as Role });
  }
  return found;
}

/** Of those, the ones whose owner has turned the assistant on: the only ones an assistant learns about. */
export const assistantVenues = async (userId: string) => (await myVenues(userId)).filter((x) => x.venue.assistant);

export const ASSISTANT_OFF = 'The assistant is turned off at this venue';

export async function mine(userId: string, slug: string) {
  const found = (await myVenues(userId)).find((x) => x.venue.slug === slug);
  if (!found) throw new BookingError('You do not have access to that venue');
  if (!found.venue.assistant) throw new BookingError(ASSISTANT_OFF);
  return found;
}

export const validDay = (v: Venue, day: string | undefined, now: Date) => {
  if (day === undefined) return dayIn(now, v.timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new BookingError('The day goes as YYYY-MM-DD');
  return day;
};

// The customer types the name: untrusted text. If it is an email (no name given), it is not shown.
export const customer = (name: string) => (!name || name.includes('@') ? 'Unnamed customer' : name.replace(/\s+/g, ' ').slice(0, 60));

async function day(userId: string, slug: string, wanted: string | undefined, now: Date) {
  const { venue: v } = await mine(userId, slug);
  const date = validDay(v, wanted, now);
  return { v, date, data: await calendar(v, userId, date) };
}

export async function calendarFor(userId: string, slug: string, wanted?: string, now = new Date()) {
  const { v, date, data } = await day(userId, slug, wanted, now);
  const time = (d: Date) => d.toLocaleTimeString('en-GB', { timeZone: v.timezone, hour: '2-digit', minute: '2-digit' });
  return {
    venue: v.name, day: date, closed: data.closed?.reason ?? null,
    bookings: data.bookings.map((b) => ({
      id: b.id, simulator: data.resources.find((r) => r.id === b.resourceId)?.name, from: time(b.startsAt), to: time(b.endsAt),
      ...(b.eventName ? { event: b.eventName } : {
        customer: customer(b.name), players: b.players, price_euros: b.priceCents / 100,
        payment: b.status === 'pending' ? 'paying now' : b.paymentStatus === 'pending' ? 'unpaid' : b.paymentStatus === 'paid' ? 'paid' : 'no charge',
        extras: data.items.filter((i) => i.bookingId === b.id).map((i) => i.name),
      }),
    })),
  };
}

export async function freeSlots(userId: string, slug: string, wanted?: string, now = new Date()) {
  const { v, date, data } = await day(userId, slug, wanted, now);
  const free = data.resources.filter((r) => r.active).map((r) => {
    const ranges: [number, number][] = [];
    if (data.hours && !data.closed) {
      for (let m = data.hours.opensMin; m + v.slotMinutes <= data.hours.closesMin; m += v.slotMinutes) {
        const start = zonedToUtc(date, m, v.timezone);
        const end = zonedToUtc(date, m + v.slotMinutes, v.timezone);
        if (start <= now || data.bookings.some((b) => b.resourceId === r.id && b.startsAt < end && b.endsAt > start)) continue;
        const last = ranges.at(-1);
        if (last && last[1] === m) last[1] = m + v.slotMinutes;
        else ranges.push([m, m + v.slotMinutes]);
      }
    }
    return { simulator: r.name, free: ranges.map(([a, b]) => `${hhmm(a)}–${hhmm(b % 1440)}`) };
  });
  return { venue: v.name, day: date, closed: data.closed?.reason ?? null, minutes_per_slot: v.slotMinutes, simulators: free };
}

export async function monthReport(userId: string, slug: string, month?: string, now = new Date()) {
  const { venue: v, role } = await mine(userId, slug);
  if (role !== 'owner') throw new BookingError('Only the owner can see the business figures');
  const r = await report(v, userId, month, now);
  const euros = (cents: number) => cents / 100;
  const pct = (busy: number, open: number) => (open ? Math.round((busy / open) * 1000) / 10 : 0);
  return {
    venue: v.name, month: r.month, up_to_today: r.untilToday,
    net_revenue_euros: euros(r.net), charged_euros: euros(r.charged), refunded_euros: euros(r.refunded),
    revenue_by_category: Object.fromEntries(r.byConcept.map((c) => [c.name, euros(c.cents)])),
    by_method: { online: euros(r.byMethod.online), at_venue: euros(r.byMethod.venue) },
    bookings: r.bookings, cancelled_or_expired: r.cancelled,
    members: { now: r.members.now, joined: r.members.joined, left: r.members.left, monthly_fees_euros: euros(r.members.monthly) },
    unspent_credit_euros: euros(r.owed),
    occupancy_by_simulator: r.bySim.map((s) => ({ simulator: s.name, percentage: pct(s.busy, s.open), hours_booked: s.busy / 60, hours_open: s.open / 60 })),
    paying_customers: r.customers.total, new_customers: r.customers.fresh,
  };
}
