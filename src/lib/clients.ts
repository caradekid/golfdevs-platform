/** The venue's players as the team sees them: everyone who has booked, signed up, subscribed or holds credit. */
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { booking, clientNote, credit, event, eventSignup, membership, membershipPlan, payment, resource, user, venueMember, venue } from '@/db/schema';
import type { Tx } from '@/db/tenant';
import { BookingError, release, type Venue } from './bookings';
import { wallet } from './credit';
import { bill, summary } from './membership';
import { accountFor, as, log, owner, team } from './staff';

/** What is waiting to be collected. A booking still being paid online is not owed yet. */
export async function debts(tx: Tx) {
  const bookings = await tx.select({ userId: booking.userId, cents: payment.amountCents, id: booking.id, at: booking.startsAt })
    .from(payment).innerJoin(booking, eq(booking.id, payment.bookingId))
    .where(and(eq(payment.status, 'pending'), eq(booking.status, 'confirmed')));
  const fees = await tx.select({ userId: membership.userId, cents: payment.amountCents, id: payment.id, at: payment.periodStart })
    .from(payment).innerJoin(membership, eq(membership.id, payment.membershipId))
    .where(and(eq(payment.status, 'pending'), eq(membership.status, 'active')));
  const signups = await tx.select({
    userId: eventSignup.userId, cents: payment.amountCents, id: payment.id,
    at: sql`(${event.startDay} + ${event.startMin} * interval '1 minute') at time zone ${venue.timezone}`.mapWith((value) => new Date(value)),
  }).from(payment).innerJoin(eventSignup, eq(eventSignup.id, payment.signupId))
    .innerJoin(event, eq(event.id, eventSignup.eventId)).innerJoin(venue, eq(venue.id, event.venueId))
    .where(and(eq(payment.status, 'pending'), eq(eventSignup.status, 'confirmed')));
  return [
    ...signups.map((d) => ({ ...d, kind: 'event' as const })),
    ...bookings.map((d) => ({ ...d, kind: 'booking' as const })),
    ...fees.map((d) => ({ ...d, kind: 'fee' as const, at: d.at! })),
  ].filter((d) => d.cents > 0).sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Bookings of players: an event holding a simulator is nobody's booking. */
const played = (tx: Tx, userId?: string) => tx.select({
  id: booking.id, userId: booking.userId, startsAt: booking.startsAt, endsAt: booking.endsAt, simulator: resource.name, noShow: booking.noShow,
}).from(booking).innerJoin(resource, eq(resource.id, booking.resourceId))
  .where(and(ne(booking.status, 'cancelled'), isNull(booking.eventId), userId ? eq(booking.userId, userId) : undefined))
  .orderBy(asc(booking.startsAt));

/** An account made by the team may have no name of its own. */
export const named = <P extends { name: string; email: string }>(p: P) => ({ ...p, name: p.name && p.name !== p.email ? p.name : p.email });

const subscriptions = async (tx: Tx, now: Date) => (await tx.select().from(membership).where(eq(membership.status, 'active')))
  .filter((m) => !m.endsAt || now < m.endsAt);

async function everyone(tx: Tx, now: Date) {
  const ids = new Set<string>();
  // Cancelled bookings count too: the person is still a client
  for (const r of await tx.select({ id: booking.userId }).from(booking).where(isNull(booking.eventId))) ids.add(r.id);
  for (const r of await tx.select({ id: eventSignup.userId }).from(eventSignup).innerJoin(event, eq(event.id, eventSignup.eventId))) ids.add(r.id);
  for (const r of await subscriptions(tx, now)) ids.add(r.userId);
  for (const r of await tx.select({ id: credit.ownerId }).from(credit)) if (r.id) ids.add(r.id);
  // Imported clients have done nothing here yet
  for (const r of await tx.select({ id: venueMember.userId }).from(venueMember).where(eq(venueMember.role, 'player'))) ids.add(r.id);
  return ids;
}

export function clientList(v: Venue, actorId: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    await bill(tx, v, now);
    const ids = await everyone(tx, now);
    if (!ids.size) return [];
    const people = await tx.select({ id: user.id, name: user.name, email: user.email }).from(user)
      .where(inArray(user.id, [...ids])).orderBy(asc(user.email));
    const owed = await debts(tx);
    const upcoming = (await played(tx)).filter((b) => b.endsAt > now);
    const subscribed = await subscriptions(tx, now);
    const plans = await tx.select().from(membershipPlan);
    const written = await tx.select({ userId: clientNote.userId, phone: clientNote.phone }).from(clientNote);
    return people.filter((p) => !p.email.endsWith('@borrado.invalid')).map((p) => ({
      ...named(p),
      phone: written.find((w) => w.userId === p.id)?.phone ?? undefined,
      next: upcoming.find((b) => b.userId === p.id)?.startsAt,
      plan: plans.find((x) => x.id === subscribed.find((m) => m.userId === p.id)?.planId)?.name,
      owesCents: owed.filter((d) => d.userId === p.id).reduce((sum, d) => sum + d.cents, 0),
    }));
  });
}

export async function clientFile(v: Venue, actorId: string, userId: string, now = new Date()) {
  const data = await as(v, actorId, team, async (tx) => {
    await release(tx, now);
    await bill(tx, v, now);
    if (!(await everyone(tx, now)).has(userId)) return null;
    const [person] = await tx.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
    const bookings = await played(tx, userId);
    const [current] = (await subscriptions(tx, now)).filter((m) => m.userId === userId);
    const [written] = await tx.select().from(clientNote).where(eq(clientNote.userId, userId));
    return {
      ...named(person),
      debts: (await debts(tx)).filter((d) => d.userId === userId),
      upcoming: bookings.filter((b) => b.endsAt > now),
      past: bookings.filter((b) => b.endsAt <= now).reverse(),
      subscription: current ? await summary(tx, current, now) : undefined,
      note: written?.note ?? '',
      phone: written?.phone ?? '',
    };
  });
  if (!data) return null;
  return { ...data, creditCents: (await wallet(v, userId, now)).reduce((sum, c) => sum + c.balance, 0) };
}

/** With country code. A Spanish mobile may be written without it. */
export function mobile(raw: string) {
  const text = raw.trim();
  if (!text) return null;
  let digits = text.replace(/[\s().-]/g, '');
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  if (/^[67]\d{8}$/.test(digits)) digits = `+34${digits}`;
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) throw new BookingError('That mobile is not valid: include the country code');
  return digits;
}

/** WhatsApp wants the number without the plus sign. */
export const whatsapp = (phone: string) => `https://wa.me/${phone.slice(1)}`;

/** The note and the mobile the team keeps. Both empty removes them. */
export function saveContact(v: Venue, actorId: string, userId: string, input: { note: string; phone: string }, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    if (!(await everyone(tx, now)).has(userId)) throw new BookingError('We could not find that client');
    const note = input.note.trim().slice(0, 1000);
    const phone = mobile(input.phone);
    if (!note && !phone) await tx.delete(clientNote).where(eq(clientNote.userId, userId));
    else await tx.insert(clientNote).values({ venueId: v.id, userId, note, phone })
      .onConflictDoUpdate({ target: [clientNote.venueId, clientNote.userId], set: { note, phone } });
    const [who] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId));
    await log(tx, v, actorId, 'Client details changed', who.email);
  });
}

const MOST_ROWS = 500;

/** Rows copied from a spreadsheet, or a CSV: a name, an email and maybe a mobile, in any order. */
export function readRows(pasted: string) {
  const lines = pasted.split(/\r?\n/).filter((l) => l.trim());
  const rows: { email: string; name: string; phone: string | null }[] = [];
  let skipped = 0;
  for (const [i, line] of lines.entries()) {
    const cells = line.split(line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',').map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
    const email = cells.find((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c));
    if (!email) {
      if (i > 0) skipped++; // the first line without an email is the column names
      continue;
    }
    let phone: string | null = null;
    let name = '';
    for (const cell of cells.filter((c) => c && c !== email)) {
      if (/^[+\d\s().-]+$/.test(cell)) {
        try { phone ??= mobile(cell); } catch { /* not a mobile: left out */ }
      } else name = name ? `${name} ${cell}` : cell;
    }
    rows.push({ email, name: name.slice(0, 80), phone });
  }
  return { rows, skipped };
}

/** Adds them as clients. Nobody is emailed, and what an account or a client file already says is kept. */
export async function importClients(v: Venue, actorId: string, pasted: string) {
  const { rows, skipped } = readRows(pasted);
  if (!rows.length) throw new BookingError('There is no line with a valid email');
  if (rows.length > MOST_ROWS) throw new BookingError('Import up to {count} at a time', { count: MOST_ROWS });
  return as(v, actorId, owner, async (tx) => {
    const done = new Set<string>();
    for (const row of rows) {
      const person = await accountFor(tx, row.email, row.name);
      await tx.insert(venueMember).values({ venueId: v.id, userId: person.id, role: 'player' }).onConflictDoNothing();
      if (row.phone) {
        await tx.insert(clientNote).values({ venueId: v.id, userId: person.id, note: '', phone: row.phone })
          .onConflictDoUpdate({ target: [clientNote.venueId, clientNote.userId], set: { phone: row.phone }, setWhere: isNull(clientNote.phone) });
      }
      done.add(person.id);
    }
    await log(tx, v, actorId, 'Clients imported', String(done.size));
    return { added: done.size, skipped };
  });
}
