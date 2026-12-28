import { randomUUID } from 'node:crypto';
import type { DurationPrice, GroupPrice } from './pricing';
import { and, asc, desc, eq, gt, inArray, lt, ne, sql, isNull, lte, like } from 'drizzle-orm';
import { addon, auditLog, booking, bookingItem, closure, credit, creditPack, discountCode, event, openingHours, payment, priceRule, proposal, resource, user, venue, venueLogo, venueMember, venuePhoto, clientNote } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { BookingError, cancelIn, carry, insert, locked, release, type Request, type Venue, type Tender } from './bookings';
import { giveBack, spendOnCharge, spentOn, takeFor, activate } from './credit';
import type { Action } from './history';
import { addDays, euros, zonedToUtc, weekdayOf, NO_EMAIL } from './time';

export type Role = 'owner' | 'staff';

export async function roleOf(v: Venue, userId: string): Promise<Role | null> {
  const [m] = await withVenue(v.id, (tx) => tx.select().from(venueMember).where(eq(venueMember.userId, userId)));
  return m?.role === 'owner' || m?.role === 'staff' ? m.role : null;
}

/** Permissions are checked here, in the same transaction as the change. */
async function allow(tx: Tx, actorId: string, roles: Role[]) {
  const [m] = await tx.select().from(venueMember).where(eq(venueMember.userId, actorId));
  if (!m || !(roles as string[]).includes(m.role)) throw new BookingError('You do not have permission to do this');
}

export function as<T>(v: Venue, actorId: string, roles: Role[], work: (tx: Tx) => Promise<T>) {
  return withVenue(v.id, async (tx) => {
    await allow(tx, actorId, roles);
    return work(tx);
  });
}
export const team: Role[] = ['owner', 'staff'];
export const owner: Role[] = ['owner'];
export const requireOwner = (v: Venue, actorId: string) => as(v, actorId, owner, async () => {});
export const log = (tx: Tx, v: Venue, actorId: string, action: Action, detail: string) =>
  tx.insert(auditLog).values({ venueId: v.id, actorId, action, detail });

export const emailOf = (raw: string) => {
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BookingError('That email is not valid');
  return email;
};

/** The account is created if missing; only whoever has that inbox can sign in to it. */
export async function accountFor(tx: Tx, rawEmail: string, name: string) {
  const email = emailOf(rawEmail);
  await tx.insert(user).values({ id: randomUUID(), email, name: name.trim() || email }).onConflictDoNothing();
  const [found] = await tx.select().from(user).where(eq(user.email, email));
  return found;
}

export function calendar(v: Venue, actorId: string, day: string) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, new Date());
    const from = zonedToUtc(day, 0, v.timezone);
    const to = zonedToUtc(addDays(day, 1), 0, v.timezone);
    return {
      resources: await tx.select().from(resource).orderBy(asc(resource.sortOrder)),
      hours: (await tx.select().from(openingHours).where(eq(openingHours.weekday, new Date(`${day}T00:00:00Z`).getUTCDay())))[0],
      closed: (await tx.select().from(closure).where(eq(closure.day, day)))[0],
      bookings: await tx.select({
        id: booking.id, resourceId: booking.resourceId, startsAt: booking.startsAt, endsAt: booking.endsAt,
        players: booking.players, priceCents: booking.priceCents, status: booking.status, name: user.name, email: user.email,
        noShow: booking.noShow, paymentId: payment.id, paymentStatus: payment.status, method: payment.method, paidCents: payment.amountCents, eventName: event.name, seriesId: booking.seriesId,
      }).from(booking).innerJoin(user, eq(user.id, booking.userId)).leftJoin(payment, eq(payment.bookingId, booking.id))
        .leftJoin(event, eq(event.id, booking.eventId))
        .where(and(ne(booking.status, 'cancelled'), lt(booking.startsAt, to), gt(booking.endsAt, from)))
        .orderBy(asc(booking.startsAt)),
      items: await tx.select({ bookingId: bookingItem.bookingId, name: bookingItem.name, deskCents: payment.amountCents }).from(bookingItem)
        .leftJoin(payment, and(eq(payment.itemId, bookingItem.id), eq(payment.status, 'paid'))),
      addons: await tx.select().from(addon).where(eq(addon.active, true)).orderBy(asc(addon.name)),
    };
  });
}

/** Seven days from `monday`: how many simulators are taken at each time. */
export function weekLoad(v: Venue, actorId: string, monday: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const sims = await tx.select({ id: resource.id }).from(resource).where(eq(resource.active, true));
    const hours = await tx.select().from(openingHours);
    const closed = new Set((await tx.select().from(closure).where(inArray(closure.day, days))).map((c) => c.day));
    const taken = await tx.select({ resourceId: booking.resourceId, startsAt: booking.startsAt, endsAt: booking.endsAt }).from(booking)
      .where(and(ne(booking.status, 'cancelled'), lt(booking.startsAt, zonedToUtc(addDays(monday, 7), 0, v.timezone)), gt(booking.endsAt, zonedToUtc(monday, 0, v.timezone))));
    const open = days.map((day) => (closed.has(day) ? undefined : hours.find((h) => h.weekday === weekdayOf(day))));
    const step = v.slotMinutes;
    const times: number[] = [];
    for (let m = Math.min(...open.map((h) => h?.opensMin ?? 1440)); m < Math.max(...open.map((h) => h?.closesMin ?? 0)); m += step) times.push(m);
    return {
      sims: sims.length,
      times,
      days: days.map((day, i) => ({
        day,
        closed: !open[i],
        // null: outside opening hours
        taken: times.map((m) => {
          const h = open[i];
          if (!h || m < h.opensMin || m >= h.closesMin) return null;
          const start = zonedToUtc(day, m, v.timezone);
          const end = zonedToUtc(day, m + step, v.timezone);
          return sims.filter((s) => taken.some((b) => b.resourceId === s.id && b.startsAt < end && b.endsAt > start)).length;
        }),
      })),
    };
  });
}

/** `pay`: collected at the venue, or a payment link for the customer. */
export async function staffBook(v: Venue, actorId: string, customer: { email: string; name: string; phone?: string }, req: Request, now = new Date(), pay: 'venue' | 'link' | 'later' = 'venue', tender?: Tender) {
  const phone = customer.phone?.trim() ?? '';
  const anonymous = !customer.email.trim();
  if (anonymous && pay === 'link') throw new BookingError('A payment link needs an email');
  if (anonymous && !customer.name.trim()) throw new BookingError('A name or an email is needed');
  const account = await as(v, actorId, team, async (tx) => {
    // The same name and mobile calling again is the same person
    const [known] = anonymous && phone
      ? await tx.select({ email: user.email }).from(clientNote).innerJoin(user, eq(user.id, clientNote.userId))
        .where(and(eq(clientNote.phone, phone), eq(user.name, customer.name.trim()), like(user.email, `%${NO_EMAIL}`)))
      : [];
    const found = await accountFor(tx, anonymous ? known?.email ?? `${randomUUID()}${NO_EMAIL}` : customer.email, customer.name);
    if (phone) {
      await tx.insert(clientNote).values({ venueId: v.id, userId: found.id, note: '', phone })
        .onConflictDoUpdate({ target: [clientNote.venueId, clientNote.userId], set: { phone }, setWhere: isNull(clientNote.phone) });
    }
    return found;
  });
  return locked(v, account.id, async (tx) => {
    await allow(tx, actorId, team);
    await release(tx, now);
    return insert(tx, v, account.id, actorId, req, now, { staff: true, pay, tender });
  });
}

async function mustNotOweMoney(tx: Parameters<Parameters<typeof as>[3]>[0], bookingId: string) {
  const [charge] = await tx.select().from(payment).where(eq(payment.bookingId, bookingId)).for('update');
  const paid = charge?.status === 'paid' && charge.amountCents > charge.refundedCents;
  if (paid || (await spentOn(tx, bookingId)).length) {
    throw new BookingError('That booking is paid and cancelling it returns money or credit: do it from Manage on the website');
  }
}

/** To know, before proposing it, whether a cancellation would move money. */
export const checkNoMoney = (v: Venue, actorId: string, bookingId: string) => as(v, actorId, team, (tx) => mustNotOweMoney(tx, bookingId));

/** `noMoney`: if there is anything to refund, do not cancel. */
export function staffCancel(v: Venue, actorId: string, bookingId: string, now = new Date(), { noMoney = false } = {}) {
  return as(v, actorId, team, async (tx) => {
    await release(tx, now);
    if (noMoney) await mustNotOweMoney(tx, bookingId);
    const { email, refunded, credited, charge, deskRefund } = await cancelIn(tx, v, actorId, bookingId, now, { staff: true, refund: true });
    return { email, refunded, credited, method: charge?.method, deskRefund };
  });
}

/** Moves a booking to another slot, keeping its price and charge. If the new one will not do, it stays put. */
export async function staffMove(v: Venue, actorId: string, bookingId: string, to: Omit<Request, 'players' | 'slots'>, now = new Date()) {
  return locked(v, actorId, async (tx) => {
    await allow(tx, actorId, team);
    await release(tx, now);
    const { booking: old, email, charge } = await cancelIn(tx, v, actorId, bookingId, now, { staff: true, refund: false });
    if (old.status === 'pending') throw new BookingError('The customer is paying for that booking: wait or cancel it');
    const slots = Math.round((old.endsAt.getTime() - old.startsAt.getTime()) / 60_000 / v.slotMinutes);
    const made = await insert(tx, v, old.userId, actorId, { ...to, slots, players: old.players }, now, { staff: true, pay: 'keep' });
    await tx.update(booking)
      .set({
        priceCents: old.priceCents, discountCents: old.discountCents, discountCodeId: old.discountCodeId,
        membershipId: old.membershipId, includedMinutes: old.includedMinutes,
      })
      .where(eq(booking.id, made.id));
    const spent = await spentOn(tx, old.id);
    await giveBack(tx, v.id, old.id);
    await takeFor(tx, v.id, spent, made.id, made.resourceId);
    await tx.update(bookingItem).set({ bookingId: made.id }).where(eq(bookingItem.bookingId, old.id));
    if (old.seriesId) await tx.update(booking).set({ seriesId: old.seriesId }).where(eq(booking.id, made.id));
    if (charge) await carry(tx, charge.id, made.id);
    return { ...made, priceCents: old.priceCents, email };
  });
}

/** Whoever did not turn up. It charges nothing: it is for the team to know. */
export function setNoShow(v: Venue, actorId: string, bookingId: string, noShow: boolean, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    const [done] = await tx.update(booking).set({ noShow })
      .where(and(eq(booking.id, bookingId), eq(booking.status, 'confirmed'), isNull(booking.eventId), lte(booking.startsAt, now)))
      .returning({ id: booking.id });
    if (!done) throw new BookingError('Only a booking that has started can be marked');
    await log(tx, v, actorId, 'Attendance changed', noShow ? 'did not turn up' : 'came');
  });
}

/** An extra sold at the desk for a booking: collected there and then, with its own charge. */
export function sellExtra(v: Venue, actorId: string, bookingId: string, addonId: string, now = new Date(), tender?: Tender) {
  return as(v, actorId, team, async (tx) => {
    const [found] = await tx.select().from(booking).where(and(eq(booking.id, bookingId), eq(booking.status, 'confirmed'))).for('update');
    if (!found || found.eventId) throw new BookingError('We could not find that booking');
    const [extra] = await tx.select().from(addon).where(and(eq(addon.id, addonId), eq(addon.active, true)));
    if (!extra) throw new BookingError('That extra is no longer offered');
    const [{ id }] = await tx.insert(bookingItem).values({ venueId: v.id, bookingId, addonId, name: extra.name, priceCents: extra.priceCents })
      .returning({ id: bookingItem.id });
    await tx.insert(payment).values({ venueId: v.id, itemId: id, method: 'venue', tender, status: 'paid', amountCents: extra.priceCents, paidAt: now });
    await log(tx, v, actorId, 'Extra sold', `${extra.name}: ${euros(extra.priceCents)}`);
  });
}

/** A pack paid at the desk: the credit is theirs at once, under their email. */
export function sellPack(v: Venue, actorId: string, customer: { email: string; name: string }, packId: string, now = new Date(), tender?: Tender) {
  return as(v, actorId, team, async (tx) => {
    const [pack] = await tx.select().from(creditPack).where(and(eq(creditPack.id, packId), eq(creditPack.active, true)));
    if (!pack) throw new BookingError('That pack is no longer on sale');
    const account = await accountFor(tx, customer.email, customer.name);
    const [{ id }] = await tx.insert(credit).values({
      venueId: v.id, kind: 'pack', name: pack.name, buyerId: account.id, ownerId: account.id,
      valueCents: pack.creditCents, resourceIds: pack.resourceIds, validDays: pack.validDays,
    }).returning({ id: credit.id });
    await tx.insert(payment).values({ venueId: v.id, creditId: id, method: 'venue', tender, status: 'paid', amountCents: pack.priceCents, paidAt: now });
    await activate(tx, v, id, now);
    await log(tx, v, actorId, 'Pack sold at the venue', `${pack.name} (${account.email})`);
    return { email: account.email, name: pack.name, creditCents: pack.creditCents, validDays: pack.validDays };
  });
}

/** The customer paid at the front desk for a pending booking. */
export function markPaid(v: Venue, actorId: string, bookingId: string, now = new Date(), tender?: Tender, useCredit = false) {
  return as(v, actorId, team, async (tx) => {
    const fromCredit = useCredit ? await spendOnCharge(tx, v, bookingId, now) : 0;
    const [done] = await tx.update(payment).set({ status: 'paid', method: 'venue', paidAt: now, tender })
      .where(and(eq(payment.bookingId, bookingId), eq(payment.status, 'pending'))).returning();
    if (!done) throw new BookingError('That booking has no pending charge');
    await tx.update(booking).set({ status: 'confirmed', holdExpiresAt: null })
      .where(and(eq(booking.id, bookingId), eq(booking.status, 'pending')));
    await log(tx, v, actorId, 'Collected at the venue', [done.amountCents ? euros(done.amountCents) : '', fromCredit ? `${euros(fromCredit)} from credit` : ''].filter(Boolean).join(', '));
  });
}

export function settings(v: Venue, actorId: string) {
  return as(v, actorId, team, async (tx) => ({
    resources: await tx.select().from(resource).orderBy(asc(resource.sortOrder)),
    prices: await tx.select().from(priceRule).orderBy(asc(priceRule.fromMin)),
    hours: await tx.select().from(openingHours),
    closures: await tx.select().from(closure).orderBy(asc(closure.day)),
  }));
}

export const whole = (n: number, min: number, max: number, label: string) => {
  if (!Number.isInteger(n) || n < min || n > max) throw new BookingError(`${label}: between {min} and {max}`, { min, max });
  return n;
};

export function saveRules(v: Venue, actorId: string, input: { name: string; maxAdvanceDays: number; maxActiveBookings: number; cancelNoticeHours: number; payAtVenue?: boolean }) {
  return as(v, actorId, owner, async (tx) => {
    if (!input.name.trim()) throw new BookingError('The venue needs a name');
    await tx.update(venue).set({
      name: input.name.trim(),
      maxAdvanceDays: whole(input.maxAdvanceDays, 0, 90, 'Days in advance'),
      maxActiveBookings: whole(input.maxActiveBookings, 1, 50, 'Upcoming bookings'),
      cancelNoticeHours: whole(input.cancelNoticeHours, 0, 168, 'Cancellation notice hours'),
      payAtVenue: input.payAtVenue,
    }).where(eq(venue.id, v.id));
    await log(tx, v, actorId, 'Rules changed', input.name.trim());
  });
}

type Sim = { id?: string; name: string; kind: 'private' | 'shared_seat'; capacity: number; priceMode: 'per_resource' | 'per_player'; active: boolean };

export function saveResource(v: Venue, actorId: string, input: Sim) {
  return as(v, actorId, owner, async (tx) => {
    if (!input.name.trim()) throw new BookingError('The simulator needs a name');
    const values = {
      name: input.name.trim(), kind: input.kind, priceMode: input.priceMode, active: input.active,
      capacity: whole(input.capacity, 1, 20, 'Capacity'),
    };
    if (input.id) await tx.update(resource).set(values).where(eq(resource.id, input.id));
    else {
      const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${resource.sortOrder}), -1) + 1` }).from(resource);
      await tx.insert(resource).values({ ...values, venueId: v.id, sortOrder: Number(next) });
    }
    await log(tx, v, actorId, input.id ? 'Simulator changed' : 'Simulator added', values.name);
  });
}

type NewPrice = {
  resourceId: string; weekdays: number[]; fromMin: number; toMin: number;
  cents?: number; durations?: DurationPrice[]; groups?: GroupPrice[];
};

/** Checks a band's tables and sorts them. */
function tables(v: Venue, input: NewPrice) {
  const money = (cents: number) => whole(cents, 0, 1_000_000, 'Price in cents');
  const durations = [...(input.durations ?? [])].sort((a, b) => a.minutes - b.minutes);
  const groups = [...(input.groups ?? [])].sort((a, b) => a.players - b.players);
  if (!durations.length && !groups.length) return null;
  if (input.cents !== undefined) throw new BookingError('Use a fixed price or the tables, not both');
  for (const d of durations) {
    money(d.cents);
    if (!Number.isInteger(d.minutes) || d.minutes <= 0 || d.minutes > 1440 || d.minutes % v.slotMinutes) {
      throw new BookingError('Each duration must be a multiple of {minutes} min', { minutes: v.slotMinutes });
    }
  }
  if (durations.length && durations[0].minutes !== v.slotMinutes) {
    throw new BookingError('The price for {minutes} min is missing, the shortest possible booking', { minutes: v.slotMinutes });
  }
  for (const g of groups) {
    money(g.cents);
    whole(g.players, 1, 20, 'Players');
  }
  if (new Set(durations.map((d) => d.minutes)).size < durations.length || new Set(groups.map((g) => g.players)).size < groups.length) {
    throw new BookingError('A price is repeated');
  }
  if (groups.length && durations.length && groups[0].players !== 2) {
    throw new BookingError('With duration pricing, the player table starts at 2 (solo players pay by duration)');
  }
  if (groups.length && !durations.length && groups[0].players !== 1) throw new BookingError('The price for 1 player is missing');
  return { durations: durations.length ? durations : null, groups: groups.length ? groups : null };
}

export function addPrice(v: Venue, actorId: string, input: NewPrice) {
  return as(v, actorId, owner, async (tx) => {
    const fromMin = whole(input.fromMin, 0, 1439, 'From');
    const toMin = whole(input.toMin, fromMin + 1, 1440, 'To (minutes)');
    const days = input.weekdays.length && input.weekdays.length < 7 ? input.weekdays : null;
    const same = await tx.select().from(priceRule).where(eq(priceRule.resourceId, input.resourceId));
    // Two overlapping rules of the same kind would give a random price
    const clash = same.some((r) => r.fromMin < toMin && fromMin < r.toMin
      && (days ? !!r.weekdays && r.weekdays.some((d) => days.includes(d)) : !r.weekdays));
    if (clash) throw new BookingError('There is already a price for part of that period: delete it first');
    const table = tables(v, input);
    const price = table ?? { centsPerSlot: whole(input.cents ?? NaN, 0, 1_000_000, 'Price in cents') };
    await tx.insert(priceRule).values({ venueId: v.id, resourceId: input.resourceId, weekdays: days, fromMin, toMin, ...price });
    await log(tx, v, actorId, 'Price added', table ? 'By table' : euros(input.cents!));
  });
}

export function removePrice(v: Venue, actorId: string, id: string) {
  return as(v, actorId, owner, async (tx) => {
    await tx.delete(priceRule).where(eq(priceRule.id, id));
    await log(tx, v, actorId, 'Price deleted', '');
  });
}

/** `range` null = closed that day of the week */
export function saveHours(v: Venue, actorId: string, week: { weekday: number; range: [number, number] | null }[]) {
  return as(v, actorId, owner, async (tx) => {
    for (const { weekday, range } of week) {
      await tx.delete(openingHours).where(eq(openingHours.weekday, weekday));
      if (!range) continue;
      const [opensMin, closesMin] = range;
      if (!(opensMin >= 0 && closesMin <= 1440 && opensMin < closesMin)) throw new BookingError('Opening time must be before closing time');
      await tx.insert(openingHours).values({ venueId: v.id, weekday, opensMin, closesMin });
    }
    await log(tx, v, actorId, 'Opening hours changed', '');
  });
}

export function addClosure(v: Venue, actorId: string, day: string, reason: string) {
  return as(v, actorId, team, async (tx) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BookingError('Choose a day');
    await release(tx, new Date());
    const taken = await tx.select({ id: booking.id }).from(booking).where(and(
      ne(booking.status, 'cancelled'),
      lt(booking.startsAt, zonedToUtc(addDays(day, 1), 0, v.timezone)),
      gt(booking.endsAt, zonedToUtc(day, 0, v.timezone)),
    ));
    if (taken.length) throw new BookingError('There are {count} bookings that day: cancel or move them before closing', { count: taken.length });
    await tx.insert(closure).values({ venueId: v.id, day, reason: reason.trim() || 'Closed' }).onConflictDoNothing();
    await log(tx, v, actorId, 'Closure added', day);
  });
}

export function removeClosure(v: Venue, actorId: string, id: string) {
  return as(v, actorId, team, async (tx) => {
    await tx.delete(closure).where(eq(closure.id, id));
    await log(tx, v, actorId, 'Closure removed', '');
  });
}

export function members(v: Venue, actorId: string) {
  return as(v, actorId, owner, (tx) =>
    tx.select({ userId: user.id, name: user.name, email: user.email, role: venueMember.role })
      .from(venueMember).innerJoin(user, eq(user.id, venueMember.userId))
      .where(inArray(venueMember.role, team)).orderBy(asc(user.email)));
}

export function setMember(v: Venue, actorId: string, email: string, role: Role | 'player') {
  return as(v, actorId, owner, async (tx) => {
    if (!['owner', 'staff', 'player'].includes(role)) throw new BookingError('Invalid role');
    const account = await accountFor(tx, email, '');
    // Without this, two owners could remove each other at once and leave the venue with none
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${v.id + 'team'}))`);
    const others = await tx.select().from(venueMember).where(and(eq(venueMember.role, 'owner'), ne(venueMember.userId, account.id)));
    if (role !== 'owner' && !others.length) throw new BookingError('The venue needs at least one owner');
    await tx.insert(venueMember).values({ venueId: v.id, userId: account.id, role })
      .onConflictDoUpdate({ target: [venueMember.venueId, venueMember.userId], set: { role } });
    await log(tx, v, actorId, 'Team changed', `${account.email}: ${role}`);
  });
}

export function history(v: Venue, actorId: string) {
  return as(v, actorId, team, (tx) =>
    tx.select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, detail: auditLog.detail, via: auditLog.via, actor: user.email })
      .from(auditLog).innerJoin(user, eq(user.id, auditLog.actorId)).orderBy(desc(auditLog.at)).limit(100));
}

/** To tell the team what players do. */
export async function teamEmails(v: Venue) {
  const rows = await withVenue(v.id, (tx) =>
    tx.select({ email: user.email }).from(venueMember).innerJoin(user, eq(user.id, venueMember.userId))
      .where(inArray(venueMember.role, team)));
  return rows.map((r) => r.email);
}

export function offers(v: Venue, actorId: string) {
  return as(v, actorId, owner, async (tx) => ({
    resources: await tx.select().from(resource).where(eq(resource.active, true)).orderBy(asc(resource.sortOrder)),
    packs: await tx.select().from(creditPack).orderBy(asc(creditPack.priceCents)),
    addons: await tx.select().from(addon).orderBy(asc(addon.name)),
    codes: await tx.select({
      id: discountCode.id, code: discountCode.code, percent: discountCode.percent, amountCents: discountCode.amountCents,
      expiresOn: discountCode.expiresOn, maxUses: discountCode.maxUses, active: discountCode.active,
      used: sql<number>`(select count(*) from ${booking} where ${booking.discountCodeId} = ${discountCode}.id and ${booking.status} <> 'cancelled')::int`,
    }).from(discountCode).orderBy(asc(discountCode.code)),
  }));
}

export function addPack(v: Venue, actorId: string, input: { name: string; priceCents: number; creditCents: number; validDays: number; resourceIds: string[] }, id?: string) {
  return as(v, actorId, owner, async (tx) => {
    if (!input.name.trim()) throw new BookingError('The pack needs a name');
    // What was already bought keeps its own terms
    const values = {
      name: input.name.trim(),
      priceCents: whole(input.priceCents, 100, 1_000_000, 'Price in cents'),
      creditCents: whole(input.creditCents, 100, 1_000_000, 'Credit in cents'),
      validDays: whole(input.validDays, 1, 1095, 'Days valid'),
      resourceIds: input.resourceIds.length ? input.resourceIds : null,
    };
    if (id) await tx.update(creditPack).set(values).where(eq(creditPack.id, id));
    else await tx.insert(creditPack).values({ venueId: v.id, ...values });
    await log(tx, v, actorId, id ? 'Pack changed' : 'Pack created', values.name);
  });
}

export function addCode(v: Venue, actorId: string, input: { code: string; percent?: number; amountCents?: number; expiresOn?: string; maxUses?: number }) {
  return as(v, actorId, owner, async (tx) => {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new BookingError('The code must be 3 to 20 letters or numbers, no spaces');
    const [made] = await tx.insert(discountCode).values({
      venueId: v.id, code,
      percent: input.percent === undefined ? null : whole(input.percent, 1, 100, 'Percentage'),
      amountCents: input.amountCents === undefined ? null : whole(input.amountCents, 1, 1_000_000, 'Amount in cents'),
      expiresOn: input.expiresOn || null,
      maxUses: input.maxUses === undefined ? null : whole(input.maxUses, 1, 1_000_000, 'Maximum uses'),
    }).onConflictDoNothing().returning();
    if (!made) throw new BookingError('A code with that name already exists');
    await log(tx, v, actorId, 'Code created', code);
  });
}

export function addAddon(v: Venue, actorId: string, name: string, priceCents: number, id?: string) {
  return as(v, actorId, owner, async (tx) => {
    if (!name.trim()) throw new BookingError('The extra needs a name');
    const values = { name: name.trim(), priceCents: whole(priceCents, 1, 100_000, 'Price in cents') };
    if (id) await tx.update(addon).set(values).where(eq(addon.id, id));
    else await tx.insert(addon).values({ venueId: v.id, ...values });
    await log(tx, v, actorId, id ? 'Extra changed' : 'Extra created', values.name);
  });
}

export function setOffer(v: Venue, actorId: string, kind: 'pack' | 'code' | 'addon', id: string, active: boolean) {
  return as(v, actorId, owner, async (tx) => {
    const table = kind === 'pack' ? creditPack : kind === 'code' ? discountCode : addon;
    await tx.update(table).set({ active }).where(eq(table.id, id));
    await log(tx, v, actorId, ({ pack: 'Pack changed', code: 'Code changed', addon: 'Extra changed' } as const)[kind], active ? 'enabled' : 'disabled');
  });
}

/** Off means nothing of this venue reaches an assistant, and nothing one asked for can be approved. */
export function saveAssistant(v: Venue, actorId: string, on: boolean) {
  return as(v, actorId, owner, async (tx) => {
    const changed = await tx.update(venue).set({ assistant: on }).where(and(eq(venue.id, v.id), ne(venue.assistant, on))).returning({ id: venue.id });
    if (!changed.length) return;
    if (!on) await tx.delete(proposal).where(eq(proposal.venueId, v.id));
    await log(tx, v, actorId, on ? 'Assistant turned on' : 'Assistant turned off', '');
  });
}

export function saveAddress(v: Venue, actorId: string, address: string) {
  return as(v, actorId, owner, async (tx) => {
    await tx.update(venue).set({ address: address.trim().slice(0, 200) || null }).where(eq(venue.id, v.id));
    await log(tx, v, actorId, 'Address changed', address.trim().slice(0, 200));
  });
}

export function saveBusiness(v: Venue, actorId: string, input: { legalName: string; taxId: string; legalAddress: string; contactEmail: string }) {
  const short = (value: string, max: number) => value.trim().slice(0, max) || null;
  return as(v, actorId, owner, async (tx) => {
    await tx.update(venue).set({
      legalName: short(input.legalName, 120), taxId: short(input.taxId, 20), legalAddress: short(input.legalAddress, 200),
      contactEmail: input.contactEmail.trim() ? emailOf(input.contactEmail) : null,
    }).where(eq(venue.id, v.id));
    await log(tx, v, actorId, 'Business details changed', '');
  });
}

/** `data` is a JPEG in base64; null takes the picture away. */
export function savePicture(v: Venue, actorId: string, kind: 'photo' | 'logo', data: string | null) {
  const table = kind === 'logo' ? venueLogo : venuePhoto;
  return as(v, actorId, owner, async (tx) => {
    // "/9j/" is how a JPEG starts in base64
    if (data !== null && (!data.startsWith('/9j/') || data.length > 900_000 || !/^[A-Za-z0-9+/=]+$/.test(data))) throw new BookingError('That photo cannot be used: try another one');
    if (data === null) await tx.delete(table).where(eq(table.venueId, v.id));
    else await tx.insert(table).values({ venueId: v.id, data }).onConflictDoUpdate({ target: table.venueId, set: { data, updatedAt: new Date() } });
    await log(tx, v, actorId, `${kind === 'logo' ? 'Logo' : 'Photo'} ${data === null ? 'removed' : 'changed'}` as const, '');
  });
}
