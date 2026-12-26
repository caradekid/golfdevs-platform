/** Connecting a venue's tools and sending them each collected sale, once. */
import { and, asc, desc, eq, gt, gte, inArray, isNull, or } from 'drizzle-orm';
import { booking, bookingItem, credit, eventSignup, integrationLink, integrationSale, membership, payment, user } from '@/db/schema';
import { withVenue, type Tx } from '@/db/tenant';
import { integration } from '@/integrations';
import { type Reason, type Sale, SendError } from '@/integrations/types';
import { BookingError, type Venue } from './bookings';
import { named } from './clients';
import { open, seal } from './secrets';
import { as, log, owner } from './staff';
import { dayIn } from './time';

export const VAT_RATES = [21, 10, 4, 0];
/** A send still unfinished after this long was cut off: it may or may not have arrived. */
const STUCK_MS = 10 * 60_000;

const known = (id: string) => {
  const found = integration(id);
  if (!found) throw new BookingError('Unknown action');
  return found;
};

export async function connect(v: Venue, actorId: string, id: string, key: string, vatPercent: number, now = new Date()) {
  const tool = known(id);
  await as(v, actorId, owner, async () => {});
  if (!key.trim()) throw new BookingError('Paste the key');
  if (!VAT_RATES.includes(vatPercent)) throw new BookingError('That VAT is not valid');
  try {
    await tool.check(key.trim());
  } catch (error) {
    if (!(error instanceof SendError)) throw error;
    console.error(id, error.message);
    throw new BookingError(error.reason === 'key' ? '{name} does not accept that key' : 'Couldn’t reach {name}. Try again in a moment.', { name: tool.name });
  }
  await as(v, actorId, owner, async (tx) => {
    const values = { secret: seal(key.trim()), vatPercent };
    await tx.insert(integrationLink).values({ venueId: v.id, provider: id, connectedAt: now, ...values })
      .onConflictDoUpdate({ target: [integrationLink.venueId, integrationLink.provider], set: values });
    await log(tx, v, actorId, 'Integration connected', tool.name);
  });
}

export function disconnect(v: Venue, actorId: string, id: string) {
  const tool = known(id);
  return as(v, actorId, owner, async (tx) => {
    await tx.delete(integrationLink).where(eq(integrationLink.provider, id));
    await log(tx, v, actorId, 'Integration disconnected', tool.name);
  });
}

/** Paid sales with what is needed to describe them. */
const sales = (tx: Tx, provider: string) => tx.select({
  payment, sale: integrationSale, extra: bookingItem.name,
  who: { a: booking.userId, b: membership.userId, c: credit.ownerId, d: eventSignup.userId },
}).from(payment)
  .leftJoin(integrationSale, and(eq(integrationSale.paymentId, payment.id), eq(integrationSale.provider, provider)))
  .leftJoin(bookingItem, eq(bookingItem.id, payment.itemId))
  .leftJoin(booking, or(eq(booking.id, payment.bookingId), eq(booking.id, bookingItem.bookingId)))
  .leftJoin(membership, eq(membership.id, payment.membershipId)).leftJoin(credit, eq(credit.id, payment.creditId))
  .leftJoin(eventSignup, eq(eventSignup.id, payment.signupId));

type Row = Awaited<ReturnType<typeof sales>>[number];
export type Kind = 'booking' | 'fee' | 'pack' | 'event' | 'extra';
const kindOf = (p: Row['payment']): Kind => (p.itemId ? 'extra' : p.membershipId ? 'fee' : p.creditId ? 'pack' : p.signupId ? 'event' : 'booking');
// The document is the venue's, in Spain: written in Spanish whoever collects
const CONCEPT = { booking: 'Reserva', fee: 'Cuota de suscripción', pack: 'Bono', event: 'Evento', extra: 'Extra' };

/** Sends what has been collected since connecting. With `retry`, one that failed. */
export async function sendSales(v: Venue, id: string, now = new Date(), retry?: string) {
  const tool = known(id);
  const work = await withVenue(v.id, async (tx) => {
    const [link] = await tx.select().from(integrationLink).where(eq(integrationLink.provider, id));
    if (!link) return null;
    const due = await sales(tx, id).where(and(
      inArray(payment.status, ['paid', 'refunded']), gte(payment.paidAt, link.connectedAt), gt(payment.amountCents, payment.refundedCents),
      retry ? eq(payment.id, retry) : isNull(integrationSale.id),
    )).orderBy(asc(payment.paidAt)).limit(20);
    const claimed: Sale[] = [];
    for (const r of due) {
      const p = r.payment;
      const grossCents = p.amountCents - p.refundedCents;
      // Claimed before sending, so that two runs at once cannot send it twice
      if (retry) {
        if (!r.sale || !(r.sale.status === 'failed' || (r.sale.status === 'sending' && now.getTime() - r.sale.at.getTime() > STUCK_MS))) continue;
        const [mine] = await tx.update(integrationSale).set({ status: 'sending', reason: null, sentCents: grossCents, at: now })
          .where(and(eq(integrationSale.id, r.sale.id), eq(integrationSale.at, r.sale.at))).returning();
        if (!mine) continue;
      } else {
        const [mine] = await tx.insert(integrationSale).values({ venueId: v.id, provider: id, paymentId: p.id, status: 'sending', sentCents: grossCents, at: now })
          .onConflictDoNothing().returning();
        if (!mine) continue;
      }
      claimed.push({
        id: p.id, day: dayIn(p.paidAt!, v.timezone), grossCents, vatPercent: link.vatPercent,
        concept: r.extra ?? CONCEPT[kindOf(p)],
      });
    }
    return { secret: link.secret, claimed };
  });
  if (!work) return;
  for (const sale of work.claimed) {
    let reason: Reason | null = null;
    try {
      await tool.send(open(work.secret), sale);
    } catch (error) {
      // A secret that cannot be read is solved the same way as a rejected one: connecting again
      reason = error instanceof SendError ? error.reason : 'key';
      console.error(id, sale.id, error);
    }
    await withVenue(v.id, (tx) => tx.update(integrationSale).set({ status: reason ? 'failed' : 'sent', reason })
      .where(and(eq(integrationSale.provider, id), eq(integrationSale.paymentId, sale.id))));
  }
}

export type SaleLine = {
  paymentId: string; day: Date; kind: Kind; extra?: string; name: string; cents: number;
  state: 'sent' | 'sending' | 'failed'; reason?: Reason; refunded: boolean;
};

export function connectionOf(v: Venue, actorId: string, id: string, now = new Date()) {
  return as(v, actorId, owner, async (tx) => {
    const [link] = await tx.select().from(integrationLink).where(eq(integrationLink.provider, id));
    if (!link) return null;
    const rows = await sales(tx, id).where(eq(integrationSale.provider, id)).orderBy(desc(payment.paidAt)).limit(30);
    const ids = rows.map((r) => r.who.a ?? r.who.b ?? r.who.c ?? r.who.d).filter((x): x is string => !!x);
    const people = ids.length ? await tx.select({ id: user.id, name: user.name, email: user.email }).from(user).where(inArray(user.id, ids)) : [];
    const lines: SaleLine[] = rows.map((r) => {
      const sale = r.sale!;
      const stuck = sale.status === 'sending' && now.getTime() - sale.at.getTime() > STUCK_MS;
      const who = r.who.a ?? r.who.b ?? r.who.c ?? r.who.d;
      return {
        paymentId: r.payment.id, day: r.payment.paidAt!, kind: kindOf(r.payment), extra: r.extra ?? undefined,
        name: named(people.find((p) => p.id === who) ?? { id: '', name: '', email: '' }).name,
        cents: sale.sentCents,
        state: stuck ? 'failed' : sale.status,
        reason: stuck ? 'no_answer' : sale.reason ?? undefined,
        // Money given back after the document was made: the tool does not know
        refunded: sale.status === 'sent' && r.payment.amountCents - r.payment.refundedCents < sale.sentCents,
      };
    });
    return { connectedAt: link.connectedAt, vatPercent: link.vatPercent, lines };
  });
}
