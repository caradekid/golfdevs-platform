import { and, asc, desc, eq, gt, gte, inArray, lt, ne } from 'drizzle-orm';
import { booking, membership, membershipPlan, payment, priceRule, resource, user } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { paysAtVenue, simulatedPayments, stripeKey } from './env';
import { stripe } from './stripe';
import { BookingError, type Venue, type Tender } from './bookings';
import { findRule, slotShares } from './pricing';
import { accountFor, as, log, owner, team, whole } from './staff';
import { dayIn, euros, weekdayOf, zonedToUtc } from './time';

export type Plan = typeof membershipPlan.$inferSelect;
type Membership = typeof membership.$inferSelect;

/** Adds months; 31 January goes to the last day of February. */
export function addMonths(date: Date, n: number) {
  const d = new Date(date);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(date.getUTCDate(), last));
  return d;
}

/** The membership month `at` falls in, counting from the start date. */
export function periodFor(started: Date, at: Date) {
  let k = 0;
  while (addMonths(started, k + 1) <= at) k++;
  return { from: addMonths(started, k), to: addMonths(started, k + 1) };
}

export async function usedMinutes(tx: Tx, membershipId: string, from: Date, to: Date, except?: string) {
  const rows = await tx.select({ id: booking.id, minutes: booking.includedMinutes }).from(booking).where(and(
    eq(booking.membershipId, membershipId), ne(booking.status, 'cancelled'), gte(booking.startsAt, from), lt(booking.startsAt, to)));
  return rows.filter((r) => r.id !== except).reduce((sum, r) => sum + r.minutes, 0);
}

/** The player's membership covering that moment. With `lock`, nobody else spends their hours at the same time. */
export async function covering(tx: Tx, userId: string, at: Date, lock: boolean) {
  const query = tx.select().from(membership).where(and(eq(membership.userId, userId), eq(membership.status, 'active')));
  const rows = await (lock ? query.for('update') : query);
  return rows.find((m) => m.startedAt! <= at && (!m.endsAt || at < m.endsAt));
}

const inWindow = (plan: Plan, weekday: number, min: number) =>
  (!plan.weekdays || plan.weekdays.includes(weekday)) && min >= plan.fromMin && min < plan.toMin;

/** What a member saves on that booking: included hours (less guests) and a discount on the rest. */
export async function memberBenefit(tx: Tx, v: Venue, b: typeof booking.$inferSelect, gross: number, lock = false) {
  const m = await covering(tx, b.userId, b.startsAt, lock);
  if (!m || !gross) return undefined;
  const [plan] = await tx.select().from(membershipPlan).where(eq(membershipPlan.id, m.planId));
  const { from, to } = periodFor(m.startedAt!, b.startsAt);
  let left = plan.includedMinutes - (await usedMinutes(tx, m.id, from, to, b.id));
  const hoursHere = !plan.resourceIds || plan.resourceIds.includes(b.resourceId);

  const day = dayIn(b.startsAt, v.timezone);
  const weekday = weekdayOf(day);
  const first = Math.round((b.startsAt.getTime() - zonedToUtc(day, 0, v.timezone).getTime()) / 60_000);
  const count = Math.round((b.endsAt.getTime() - b.startsAt.getTime()) / 60_000 / v.slotMinutes);
  const rules = await tx.select().from(priceRule);
  const mins = Array.from({ length: count }, (_, i) => first + i * v.slotMinutes);
  const [sim] = await tx.select({ priceMode: resource.priceMode }).from(resource).where(eq(resource.id, b.resourceId));
  const shares = slotShares(
    mins.map((min) => findRule(rules, b.resourceId, weekday, min)),
    { slotMinutes: v.slotMinutes, players: b.players, perPlayer: sim?.priceMode === 'per_player' },
  );
  const slots = mins.map((min, i) => ({ min, cents: shares?.[i] ?? 0 }));
  // The booking price may predate a rate change: it is split proportionally
  const total = slots.reduce((sum, s) => sum + s.cents, 0);

  let free = 0;
  let discounted = 0;
  let minutes = 0;
  for (const s of slots) {
    if (!inWindow(plan, weekday, s.min)) continue;
    const value = total ? (gross * s.cents) / total : gross / count;
    if (hoursHere && left >= v.slotMinutes) {
      free += value;
      left -= v.slotMinutes;
      minutes += v.slotMinutes;
    } else discounted += (value * plan.discountPercent) / 100;
  }
  const guests = Math.min(free, (plan.guestCentsPerHour * (b.players - 1) * minutes) / 60);
  const off = Math.round(free - guests + discounted);
  if (off <= 0) return undefined;
  return { membershipId: m.id, name: plan.name, off: Math.min(off, gross), minutes, guests: Math.round(guests) };
}

/**
 * Records the fees for months that have started. With simulated payments, online ones count as collected;
 * front desk ones stay pending until the team marks them.
 * With a Stripe subscription the month is paid when Stripe says it has charged it (`renewal`).
 */
export async function bill(tx: Tx, v: Venue, now: Date) {
  const rows = await tx.select({ m: membership, price: membershipPlan.priceCents }).from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId)).where(eq(membership.status, 'active'));
  for (const { m, price } of rows) {
    if (m.stripeSubscription) continue; // Stripe says when it has charged each month
    for (let k = 1; ; k++) {
      const periodStart = addMonths(m.startedAt!, k);
      if (periodStart > now || (m.endsAt && periodStart >= m.endsAt)) break;
      const auto = m.method === 'online' && simulatedPayments();
      await tx.insert(payment).values({
        venueId: v.id, membershipId: m.id, periodStart, method: m.method, amountCents: price,
        status: auto ? 'paid' : 'pending', paidAt: auto ? periodStart : null,
      }).onConflictDoNothing();
    }
  }
}

const alive = (rows: Membership[], now: Date) => rows.find((m) => m.status === 'active' && (!m.endsAt || now < m.endsAt));

export function plansFor(v: Venue, planId?: string) {
  return withVenue(v.id, async (tx) => {
    const rows = await tx.select().from(membershipPlan).where(eq(membershipPlan.active, true)).orderBy(asc(membershipPlan.priceCents));
    // Link-only plans show only to someone who arrives with the link
    return rows.filter((p) => p.visibility === 'public' || (p.visibility === 'link' && p.id === planId));
  });
}

async function create(tx: Tx, v: Venue, userId: string, plan: Plan, method: 'online' | 'venue', now: Date) {
  const rows = await tx.select().from(membership).where(eq(membership.userId, userId));
  if (alive(rows, now)) throw new BookingError('There is already an active subscription: it has to end first');
  // Unpaid sign-up attempts are voided so two plans cannot be paid for
  const stale = rows.filter((m) => m.status === 'pending').map((m) => m.id);
  if (stale.length) {
    await tx.update(payment).set({ status: 'void' }).where(and(inArray(payment.membershipId, stale), eq(payment.status, 'pending')));
  }
  const [{ id }] = await tx.insert(membership).values({ venueId: v.id, userId, planId: plan.id, method }).returning({ id: membership.id });
  const [{ id: paymentId }] = await tx.insert(payment).values({
    venueId: v.id, membershipId: id, periodStart: now, method, status: 'pending', amountCents: plan.priceCents,
  }).returning({ id: payment.id });
  return { id, paymentId };
}

export function buyMembership(v: Venue, userId: string, planId: string, now = new Date()) {
  if (paysAtVenue(v)) throw new BookingError('Payments here are made at the venue');
  return withVenue(v.id, async (tx) => {
    const [plan] = await tx.select().from(membershipPlan).where(and(eq(membershipPlan.id, planId), eq(membershipPlan.active, true)));
    if (!plan || plan.visibility === 'staff') throw new BookingError('That plan is not on sale');
    return create(tx, v, userId, plan, 'online', now);
  });
}

/** Once the first fee is paid, the month starts counting. */
export async function start(tx: Tx, v: Venue, paymentId: string, now: Date, subscription?: string) {
  const [fee] = await tx.select().from(payment).where(eq(payment.id, paymentId));
  const [m] = await tx.select().from(membership).where(and(eq(membership.id, fee.membershipId!), eq(membership.status, 'pending')));
  if (!m) return;
  const rows = await tx.select().from(membership).where(eq(membership.userId, m.userId));
  if (alive(rows, now)) throw new BookingError('You already have an active subscription');
  await tx.update(membership).set({ status: 'active', startedAt: now, stripeSubscription: subscription, stripeAccount: fee.stripeAccount }).where(eq(membership.id, m.id));
  await tx.update(payment).set({ periodStart: now }).where(eq(payment.id, paymentId));
  await log(tx, v, m.userId, 'New subscriber', euros(fee.amountCents));
}

export async function summary(tx: Tx, m: Membership, now: Date) {
  const [plan] = await tx.select().from(membershipPlan).where(eq(membershipPlan.id, m.planId));
  const { from, to } = periodFor(m.startedAt!, now);
  const fees = await tx.select().from(payment).where(eq(payment.membershipId, m.id)).orderBy(desc(payment.periodStart));
  return { ...m, plan, renews: to, used: await usedMinutes(tx, m.id, from, to), fees };
}

export function myMembership(v: Venue, userId: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    await bill(tx, v, now);
    const m = alive(await tx.select().from(membership).where(eq(membership.userId, userId)), now);
    return m ? summary(tx, m, now) : null;
  });
}

/** Cancel at the end of the paid month, or undo it. */
async function setEnd(tx: Tx, v: Venue, actorId: string, m: Membership, leave: boolean, now: Date) {
  const endsAt = leave ? periodFor(m.startedAt!, now).to : null;
  if (!leave && m.stripeAccount && m.stripeAccount !== v.stripeAccount) throw new BookingError('This venue no longer charges that way: subscribe again when yours ends');
  if (endsAt) {
    const later = await tx.select({ id: booking.id }).from(booking)
      .where(and(eq(booking.membershipId, m.id), ne(booking.status, 'cancelled'), gte(booking.startsAt, endsAt)));
    if (later.length) throw new BookingError('There are {count} bookings with subscription benefits after that date: cancel them first', { count: later.length });
  }
  await tx.update(membership).set({ endsAt }).where(eq(membership.id, m.id));
  await log(tx, v, actorId, leave ? 'Membership cancellation requested' : 'Cancellation undone', '');
  // Last, so that if Stripe fails nothing is saved here either
  if (m.stripeSubscription && stripeKey()) {
    await stripe(`subscriptions/${m.stripeSubscription}`, { cancel_at_period_end: String(leave) }, { account: m.stripeAccount }).catch((error) => {
      console.error('stripe', error);
      throw new BookingError('Couldn’t reach the payment provider. Try again in a moment.');
    });
  }
}

export function setLeaving(v: Venue, userId: string, leave: boolean, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    const m = alive(await tx.select().from(membership).where(eq(membership.userId, userId)).for('update'), now);
    if (!m) throw new BookingError('You do not have an active subscription');
    await setEnd(tx, v, userId, m, leave, now);
  });
}

// ── Management ──

export function memberAdmin(v: Venue, actorId: string, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    await bill(tx, v, now);
    const rows = await tx.select({ m: membership, email: user.email }).from(membership)
      .innerJoin(user, eq(user.id, membership.userId)).where(and(eq(membership.status, 'active'))).orderBy(asc(user.email));
    const members = [];
    for (const { m, email } of rows) {
      if (!m.endsAt || now < m.endsAt) members.push({ ...(await summary(tx, m, now)), email });
    }
    return {
      members,
      plans: await tx.select().from(membershipPlan).orderBy(asc(membershipPlan.priceCents)),
      resources: await tx.select().from(resource).where(eq(resource.active, true)).orderBy(asc(resource.sortOrder)),
    };
  });
}

/** The team signs up someone who pays at the venue. */
export function assignMember(v: Venue, actorId: string, email: string, planId: string, now = new Date(), tender?: Tender) {
  return as(v, actorId, team, async (tx) => {
    const [plan] = await tx.select().from(membershipPlan).where(and(eq(membershipPlan.id, planId), eq(membershipPlan.active, true)));
    if (!plan) throw new BookingError('Choose a plan');
    const account = await accountFor(tx, email, '');
    const made = await create(tx, v, account.id, plan, 'venue', now);
    await tx.update(payment).set({ status: 'paid', paidAt: now, tender }).where(eq(payment.id, made.paymentId));
    await tx.update(membership).set({ status: 'active', startedAt: now }).where(eq(membership.id, made.id));
    await log(tx, v, actorId, 'New subscriber', `${account.email}: ${plan.name}, paid at the venue`);
  });
}

export function endMember(v: Venue, actorId: string, membershipId: string, leave: boolean, now = new Date()) {
  return as(v, actorId, team, async (tx) => {
    const [m] = await tx.select().from(membership).where(and(eq(membership.id, membershipId), eq(membership.status, 'active'))).for('update');
    if (!m) throw new BookingError('We could not find that subscription');
    await setEnd(tx, v, actorId, m, leave, now);
  });
}

/** Stripe has charged a later month. `from` is when that month starts for Stripe, within moments of ours. */
export function renewal(v: Venue, subscription: string, from: Date, amountCents: number, intent: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    const [m] = await tx.select().from(membership).where(eq(membership.stripeSubscription, subscription)).for('update');
    if (!m?.startedAt) return;
    const k = Math.round((from.getTime() - m.startedAt.getTime()) / (30.44 * 86_400_000));
    const paid = { status: 'paid' as const, method: 'online' as const, amountCents, paidAt: now, stripeIntent: intent, stripeAccount: m.stripeAccount };
    await tx.insert(payment).values({ venueId: v.id, membershipId: m.id, periodStart: addMonths(m.startedAt, k), ...paid })
      .onConflictDoUpdate({ target: [payment.membershipId, payment.periodStart], set: paid, setWhere: eq(payment.status, 'pending') });
  });
}

/** Who a subscription belongs to, to tell them a charge has failed. */
export function subscriber(v: Venue, subscription: string) {
  return withVenue(v.id, async (tx) => {
    const [found] = await tx.select({ email: user.email, plan: membershipPlan.name }).from(membership)
      .innerJoin(user, eq(user.id, membership.userId)).innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
      .where(eq(membership.stripeSubscription, subscription));
    return found;
  });
}

/** Stripe has ended the subscription (card never accepted, or cancelled there): the benefits stop. */
export function subscriptionEnded(v: Venue, subscription: string, now = new Date()) {
  return withVenue(v.id, async (tx) => {
    const [m] = await tx.select().from(membership).where(eq(membership.stripeSubscription, subscription)).for('update');
    if (!m || (m.endsAt && m.endsAt <= now)) return;
    await tx.update(membership).set({ endsAt: now }).where(eq(membership.id, m.id));
    await log(tx, v, m.userId, 'Membership ended', 'Stripe');
  });
}

export function markFee(v: Venue, actorId: string, paymentId: string, now = new Date(), tender?: Tender) {
  return as(v, actorId, team, async (tx) => {
    const [done] = await tx.update(payment).set({ status: 'paid', method: 'venue', paidAt: now, tender })
      .where(and(eq(payment.id, paymentId), eq(payment.status, 'pending'), gt(payment.amountCents, 0))).returning();
    if (!done?.membershipId) throw new BookingError('That fee is not pending');
    await log(tx, v, actorId, 'Fee collected at the venue', euros(done.amountCents));
  });
}

type NewPlan = {
  name: string; priceCents: number; includedHours: number; resourceIds: string[]; discountPercent: number;
  guestCentsPerHour: number; weekdays: number[]; fromMin: number; toMin: number; visibility: string;
};

/** With `id`, changes that plan. With subscribers only its name and how it is sold can change: nobody's terms move under them. */
export function addPlan(v: Venue, actorId: string, p: NewPlan, id?: string, now = new Date()) {
  return as(v, actorId, owner, async (tx) => {
    if (!p.name.trim()) throw new BookingError('The plan needs a name');
    if (!['public', 'link', 'staff'].includes(p.visibility)) throw new BookingError('Choose how people sign up');
    if (id && alive(await tx.select().from(membership).where(eq(membership.planId, id)), now)) {
      await tx.update(membershipPlan).set({ name: p.name.trim(), visibility: p.visibility as Plan['visibility'] }).where(eq(membershipPlan.id, id));
      return log(tx, v, actorId, 'Plan changed', p.name.trim());
    }
    const fromMin = whole(p.fromMin, 0, 1439, 'From');
    const values = {
      name: p.name.trim(), visibility: p.visibility as Plan['visibility'],
      priceCents: whole(p.priceCents, 100, 1_000_000, 'Fee in cents'),
      includedMinutes: whole(Math.round(p.includedHours * 60), 0, 44_640, 'Included minutes'),
      resourceIds: p.resourceIds.length ? p.resourceIds : null,
      discountPercent: whole(p.discountPercent, 0, 100, 'Discount'),
      guestCentsPerHour: whole(p.guestCentsPerHour, 0, 100_000, 'Guest rate in cents'),
      weekdays: p.weekdays.length && p.weekdays.length < 7 ? p.weekdays : null,
      fromMin, toMin: whole(p.toMin, fromMin + 1, 1440, 'To'),
    };
    if (id) await tx.update(membershipPlan).set(values).where(eq(membershipPlan.id, id));
    else await tx.insert(membershipPlan).values({ venueId: v.id, ...values });
    await log(tx, v, actorId, id ? 'Plan changed' : 'Plan created', p.name.trim());
  });
}

export function setPlanActive(v: Venue, actorId: string, id: string, active: boolean) {
  return as(v, actorId, owner, async (tx) => {
    await tx.update(membershipPlan).set({ active }).where(eq(membershipPlan.id, id));
    await log(tx, v, actorId, 'Plan changed', active ? 'on sale' : 'withdrawn');
  });
}
