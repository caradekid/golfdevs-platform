import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  auditLog, booking, bookingItem, clientNote, proposal, credit, creditEntry, event, eventSignup, membership, membershipPlan,
  passkey, payment, resource, session, stripeCustomer, user, venue, venueMember, waiting,
} from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { connectedApps } from './apps';
import { BookingError } from './bookings';
import { forgetCards } from './customers';

const venues = () => db.select().from(venue);

/** Everything stored about a person (access and portability). Only their own data. */
export async function exportData(userId: string) {
  const [me] = await db.select().from(user).where(eq(user.id, userId));
  const sessions = await db.select({ createdAt: session.createdAt, expiresAt: session.expiresAt, ip: session.ipAddress, browser: session.userAgent })
    .from(session).where(eq(session.userId, userId));
  const passkeys = await db.select({ device: passkey.name, createdAt: passkey.createdAt }).from(passkey).where(eq(passkey.userId, userId));
  const places = [];
  for (const v of await venues()) {
    const data = await withVenue(v.id, async (tx) => {
      const bookings = await tx.select({
        id: booking.id, simulator: resource.name, startsAt: booking.startsAt, endsAt: booking.endsAt, players: booking.players,
        priceCents: booking.priceCents, discountCents: booking.discountCents, status: booking.status, noShow: booking.noShow, createdAt: booking.createdAt,
      }).from(booking).innerJoin(resource, eq(resource.id, booking.resourceId)).where(eq(booking.userId, userId)).orderBy(desc(booking.startsAt));
      const items = bookings.length
        ? await tx.select({ id: bookingItem.id, bookingId: bookingItem.bookingId, name: bookingItem.name, priceCents: bookingItem.priceCents })
          .from(bookingItem).where(inArray(bookingItem.bookingId, bookings.map((b) => b.id)))
        : [];
      const credits = await tx.select().from(credit).where(or(eq(credit.ownerId, userId), eq(credit.buyerId, userId)));
      const movements = credits.length
        ? await tx.select({ creditId: creditEntry.creditId, deltaCents: creditEntry.deltaCents, at: creditEntry.at }).from(creditEntry)
          .where(inArray(creditEntry.creditId, credits.filter((c) => c.ownerId === userId).map((c) => c.id)))
        : [];
      const memberships = await tx.select({ id: membership.id, plan: membershipPlan.name, status: membership.status, startedAt: membership.startedAt, endsAt: membership.endsAt })
        .from(membership).innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId)).where(eq(membership.userId, userId));
      const signups = await tx.select({ id: eventSignup.id, event: event.name, partnerName: eventSignup.partnerName, status: eventSignup.status, createdAt: eventSignup.createdAt })
        .from(eventSignup).innerJoin(event, eq(event.id, eventSignup.eventId)).where(eq(eventSignup.userId, userId));
      const mine = [
        bookings.length ? inArray(payment.bookingId, bookings.map((b) => b.id)) : undefined,
        credits.some((c) => c.buyerId === userId) ? inArray(payment.creditId, credits.filter((c) => c.buyerId === userId).map((c) => c.id)) : undefined,
        memberships.length ? inArray(payment.membershipId, memberships.map((m) => m.id)) : undefined,
        items.length ? inArray(payment.itemId, items.map((i) => i.id)) : undefined,
        signups.length ? inArray(payment.signupId, signups.map((s) => s.id)) : undefined,
      ].filter((c) => c !== undefined);
      const payments = mine.length
        ? await tx.select({ method: payment.method, tender: payment.tender, status: payment.status, amountCents: payment.amountCents, refundedCents: payment.refundedCents, createdAt: payment.createdAt, paidAt: payment.paidAt })
          .from(payment).where(or(...mine))
        : [];
      const actions = await tx.select({ at: auditLog.at, action: auditLog.action }).from(auditLog).where(eq(auditLog.actorId, userId));
      const waitingFor = await tx.select({ startsAt: waiting.startsAt, askedAt: waiting.createdAt }).from(waiting).where(eq(waiting.userId, userId));
      const [teamRecord] = await tx.select({ note: clientNote.note, mobile: clientNote.phone }).from(clientNote).where(eq(clientNote.userId, userId));
      // Changes an assistant has proposed by them, or that name them
      const proposals = await tx.select({ change: proposal.change, details: proposal.details, askedAt: proposal.createdAt }).from(proposal)
        .where(or(eq(proposal.userId, userId), sql`lower(${proposal.args}->>'customer_email') = lower(${me.email})`));
      // The reference Stripe knows them by; the cards themselves are only in Stripe
      const savedCards = await tx.select({ stripeCustomer: stripeCustomer.customer }).from(stripeCustomer).where(eq(stripeCustomer.userId, userId));
      const role = (await tx.select({ role: venueMember.role }).from(venueMember).where(eq(venueMember.userId, userId)))[0]?.role;
      // A gift code they bought is still theirs; so is the code of a card given to them
      return {
        role, teamRecord, proposals, savedCards, bookings, waitingFor, extras: items, payments, memberships, events: signups, actions,
        credit: credits.map((c) => ({ kind: c.kind, name: c.name, valueCents: c.valueCents, code: c.code, bought: c.buyerId === userId, owned: c.ownerId === userId, expiresAt: c.expiresAt })),
        creditMovements: movements,
      };
    });
    if (Object.values(data).some((x) => (Array.isArray(x) ? x.length : x))) places.push({ venue: v.name, ...data });
  }
  return { exportedAt: new Date(), account: { email: me.email, name: me.name, language: me.locale, emailVerified: me.emailVerified, createdAt: me.createdAt }, sessions, passkeys, connectedApps: await connectedApps(userId), venues: places };
}

/** What stops the account being deleted now, and the credit that would be lost. */
export async function deletionCheck(userId: string, now = new Date()) {
  const blockers: string[] = [];
  let balanceCents = 0;
  for (const v of await venues()) {
    await withVenue(v.id, async (tx) => {
      // Anyone who books is listed at the venue as "player": that does not make them team
      if ((await tx.select({ id: venueMember.id }).from(venueMember).where(and(eq(venueMember.userId, userId), ne(venueMember.role, 'player')))).length) {
        blockers.push(`You're on the team at ${v.name}: the owner has to remove you first.`);
      }
      const bookings = await tx.select({ id: booking.id }).from(booking)
        .where(and(eq(booking.userId, userId), ne(booking.status, 'cancelled'), gt(booking.endsAt, now)));
      if (bookings.length) blockers.push(`You have upcoming bookings at ${v.name}: cancel them first.`);
      const members = await tx.select({ id: membership.id }).from(membership)
        .where(and(eq(membership.userId, userId), eq(membership.status, 'active'), or(isNull(membership.endsAt), gt(membership.endsAt, now))));
      if (members.length) blockers.push(`You're still a member of ${v.name}: you can delete your account once the membership ends.`);
      const signups = await tx.select({ id: eventSignup.id, day: event.startDay }).from(eventSignup).innerJoin(event, eq(event.id, eventSignup.eventId))
        .where(and(eq(eventSignup.userId, userId), ne(eventSignup.status, 'cancelled'), eq(event.status, 'active'), sql`${event.startDay}::date + ${event.weeks} * 7 > ${now.toISOString()}::date`));
      if (signups.length) blockers.push(`You're signed up to an event at ${v.name}: withdraw first.`);
      const [{ total }] = await tx.select({ total: sql<number>`coalesce(sum(${creditEntry.deltaCents}), 0)::int` })
        .from(creditEntry).innerJoin(credit, eq(credit.id, creditEntry.creditId))
        .where(and(eq(credit.ownerId, userId), gt(credit.expiresAt, now)));
      balanceCents += total;
    });
  }
  return { blockers, balanceCents };
}

/** Deletes personal data. The figures (bookings and charges) stay, no longer tied to a person. */
export async function deleteAccount(userId: string, acceptsLoss: boolean) {
  const { blockers, balanceCents } = await deletionCheck(userId);
  if (blockers.length) throw new BookingError(blockers[0]);
  if (balanceCents > 0 && !acceptsLoss) throw new BookingError('Tick the box to confirm you will lose your credit');
  await forgetCards(userId);
  await db.execute(sql`select forget_user(${userId})`);
}
