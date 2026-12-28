/**
 * Payment through Stripe Checkout. Card details never pass through this site.
 * A payment is only accepted after asking Stripe, never on the browser's word.
 */
import { and, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { booking, eventSignup, payment, user as users, venue } from '@/db/schema';
import { db } from '@/db/client';
import { withVenue } from '@/db/tenant';
import { alert } from './alerts';
import { BookingError, type Venue } from './bookings';
import type { Choice } from './credit';
import { customerFor } from './customers';
import { liveMode, simulatedPayments, stripeKey } from './env';
import { bookingActions, bookingRows, notifyTeam, safeMail, venueUrl } from './notify';
import type { Locale, T } from './i18n';
import { paymentDetail, settle } from './payments';
import { stripe, StripeError } from './stripe';
import { euros } from './time';

/** The minimum Stripe allows in euros. */
const MIN_CENTS = 50;
/** Stripe will not expire its page before 30 minutes, so the slot is held a bit longer. */
const CHECKOUT_MINUTES = 31;

type Session = {
  id: string; url: string | null; status: string; payment_status: string; payment_intent: string | null;
  amount_total: number; metadata: Record<string, string>;
  mode?: string; subscription?: string | null; invoice?: string | null;
};

/** Returns the Stripe page URL, or null if there is nothing left to charge. */
export async function startCheckout(v: Venue, paymentId: string, choice: Choice, expected: number | undefined, now = new Date(), language: Locale = 'en') {
  const found = await paymentDetail(v, paymentId, now, choice);
  if (found.payment.status !== 'pending') return null;
  if (found.quote?.codeError) throw new BookingError(found.quote.codeError);
  const amount = found.quote ? found.quote.due : found.payment.amountCents;
  if (found.quote && expected !== undefined && expected !== amount) throw new BookingError('The total has changed: check it before paying');
  if (amount === 0) return null;
  if (amount < MIN_CENTS) throw new BookingError('The minimum card payment is {amount}', { amount: euros(MIN_CENTS) });

  // Real money never lands in the platform's own account
  const account = v.stripeReady ? v.stripeAccount : null;
  if (liveMode() && !account) throw new BookingError('Payments here are made at the venue');

  // Only one page can stay open, so the same thing is not paid twice
  if (found.payment.stripeSession) {
    await stripe(`checkout/sessions/${found.payment.stripeSession}/expire`, {}, { account: found.payment.stripeAccount }).catch((error) => {
      if (!(error instanceof StripeError)) throw error; // already closed or paid
    });
  }

  // The hold is extended while paying, but not forever: only during the first hour
  const until = new Date(now.getTime() + CHECKOUT_MINUTES * 60_000);
  const recent = new Date(now.getTime() - 3_600_000);
  await withVenue(v.id, async (tx) => {
    for (const [table, id] of [[booking, found.payment.bookingId], [eventSignup, found.payment.signupId]] as const) {
      if (!id) continue;
      await tx.update(table).set({ holdExpiresAt: sql`greatest(${table.holdExpiresAt}, ${until.toISOString()}::timestamptz)` })
        .where(and(eq(table.id, id), eq(table.status, 'pending'), gt(table.createdAt, recent)));
    }
  });

  // A subscription: the first month is paid here and Stripe charges the card each month after
  const monthly = !!found.payment.membershipId;
  const back = `${process.env.BETTER_AUTH_URL}/v/${v.slug}/pay/${paymentId}`;
  // Anyone with the link can pay, so saved cards are only offered to their owner, signed in
  const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.email, found.email));
  const isOwner = !!owner && owner.id === choice.userId;
  const customer = isOwner
    // If Stripe refuses it, paying still works, without a saved card
    ? await customerFor(v, owner.id, found.email, account).catch((error) => { console.error('stripe customer', error); return undefined; })
    : undefined;
  const session = await stripe<Session>('checkout/sessions', {
    mode: monthly ? 'subscription' : 'payment',
    locale: language === 'en' ? 'en' : 'es', // Stripe's page has no Catalan or Galician
    allowed_payment_method_types: ['card'],
    line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: amount, product_data: { name: v.name }, recurring: monthly ? { interval: 'month' } : undefined } }],
    subscription_data: monthly ? { metadata: { venue: v.slug } } : undefined,
    success_url: `${back}?session={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
    expires_at: Math.floor(until.getTime() / 1000),
    ...(customer
      // "Save my card" is the player's choice; a saved one can be removed on the same page
      ? { customer, saved_payment_method_options: { payment_method_save: 'enabled', payment_method_remove: 'enabled' } }
      : isOwner ? { customer_email: found.email } : {}),
    // What was chosen at payment; everything is recalculated on confirmation
    metadata: {
      venue: v.slug, payment: paymentId, code: choice.code, user: choice.userId,
      credit: choice.useCredit ? '1' : undefined, addons: choice.addons?.join(',') || undefined,
    },
  }, { account });
  await withVenue(v.id, (tx) => tx.update(payment).set({ stripeSession: session.id, stripeAccount: account }).where(eq(payment.id, paymentId)));
  return session.url;
}

/**
 * The player presses Pay. Returns Stripe's page to go to, or null once it has been settled here.
 * With Stripe connected, or without simulated payments, only what costs nothing is settled without it,
 * whatever the browser says it expects.
 */
export async function payOnSite(v: Venue, paymentId: string, choice: Choice, expected: number | undefined, now = new Date(), language: Locale = 'en') {
  const checkout = stripeKey() ? await startCheckout(v, paymentId, choice, expected, now, language) : null;
  if (checkout) return checkout;
  await confirmationMails(v, await settle(v, paymentId, now, choice, stripeKey() || !simulatedPayments() ? 0 : expected));
  return null;
}

/** The charge behind an invoice, needed to refund it. */
export async function invoiceIntent(invoice: string, account?: string | null) {
  const { data } = await stripe<{ data: { payment: { payment_intent?: string } }[] }>(`invoice_payments?invoice=${invoice}&status=paid`, undefined, { account });
  return data[0]?.payment.payment_intent ?? null;
}

const endSubscription = (id: string, account?: string | null) =>
  stripe(`subscriptions/${id}`, undefined, { method: 'DELETE', account }).catch((error) => {
    if (!(error instanceof StripeError && error.code === 'resource_missing')) throw error;
  });

async function refundAll(intent: string, account?: string | null) {
  await stripe('refunds', { payment_intent: intent }, { idempotencyKey: `all-${intent}`, account }).catch((error) => {
    if (!(error instanceof StripeError && error.code === 'charge_already_refunded')) throw error;
  });
}

export type Completed = 'paid' | 'already' | 'refunded' | 'unpaid';

/**
 * Called by the Stripe webhook and the player's return, sometimes at once and several times.
 * If what was paid for can no longer be delivered, the money is refunded.
 */
export async function completeCheckout(sessionId: string, now = new Date(), account?: string | null): Promise<{ result: Completed; paymentId?: string }> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return { result: 'unpaid' };
  const session = await stripe<Session>(`checkout/sessions/${sessionId}`, undefined, { account });
  const { venue: slug, payment: paymentId, code, user, credit, addons } = session.metadata ?? {};
  const subscription = session.subscription ?? undefined;
  const intent = subscription && session.invoice ? await invoiceIntent(session.invoice, account) : session.payment_intent;
  if (session.payment_status !== 'paid' || !intent || !slug || !paymentId) return { result: 'unpaid' };
  const [v] = await db.select().from(venue).where(eq(venue.slug, slug));
  // A venue can write any metadata in its own account: it only counts for its own payments
  const gone = !!v && !!account && account !== v.stripeAccount;
  // An account the venue has since disconnected only counts for pages we opened in it
  const opened = gone ? (await withVenue(v.id, (tx) => tx.select().from(payment).where(and(eq(payment.stripeSession, sessionId), eq(payment.stripeAccount, account!)))))[0] : undefined;
  if (!v || (gone && opened?.id !== paymentId)) return { result: 'unpaid' };

  // Nothing to deliver: the money goes back and the card is not charged again
  const undo = async () => {
    if (subscription) await endSubscription(subscription, account);
    await refundAll(intent, account);
  };

  // Paid after the venue disconnected the account: nothing is delivered there any more
  if (gone && opened!.status === 'pending') {
    await undo();
    return { result: 'refunded', paymentId };
  }

  let done;
  try {
    done = await settle(v, paymentId, now, { code, userId: user, useCredit: credit === '1', addons: addons?.split(',') }, session.amount_total, intent, subscription);
    // For fees, packs and events the amount is fixed in the database: it must match what was charged
    if (done.result === 'paid' && done.payment.amountCents !== session.amount_total) await alert('Stripe: amount mismatch', new Error('The amount charged does not match'));
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    await undo();
    return { result: 'refunded', paymentId };
  }
  if (done.result === 'paid') {
    await confirmationMails(v, done);
    return { result: 'paid', paymentId };
  }
  // Paid another way, or expired: this charge is surplus
  if (done.payment.stripeIntent !== intent) {
    await undo();
    return { result: 'refunded', paymentId };
  }
  return { result: 'already', paymentId };
}

/**
 * The player is back from the payment page. A made-up or mistyped link is not a failure:
 * only what may involve money raises an alert.
 */
export async function returnFromStripe(v: Venue, paymentId: string, sessionId: string) {
  try {
    const { payment: found } = await paymentDetail(v, paymentId);
    return await completeCheckout(sessionId, new Date(), found.stripeAccount);
  } catch (error) {
    // No such payment, or no such page in Stripe
    if (error instanceof BookingError || (error instanceof StripeError && error.code === 'resource_missing')) return undefined;
    console.error('stripe', error);
    await alert('Return from Stripe', error);
    return undefined;
  }
}

export async function confirmationMails(v: Venue, done: Awaited<ReturnType<typeof settle>>) {
  if (done.result !== 'paid') return;
  const write = (subject: string, title: string, rows: (t: T) => { label: string; value: string }[], label: string, path: string) =>
    safeMail(done.email, (t) => ({
      subject: t(subject, { venue: v.name }), venue: v.name, title: t(title), rows: rows(t), button: { label: t(label), url: venueUrl(v, path) },
      // Bought online, so the receipt says where to withdraw
      ...(done.credit || done.plan ? { links: [{ label: t('Withdraw from contract here'), url: venueUrl(v, '/withdraw') }] } : {}),
    }));
  const player = (t: T) => ({ label: t('Player'), value: done.email });
  const paid = (t: T) => ({ label: t('Paid'), value: euros(done.payment.amountCents, t.locale) });
  if (done.booking) {
    const { id, startsAt } = done.booking;
    const rows = (t: T) => [...bookingRows(t, v, { resourceName: done.simName, startsAt }), paid(t)];
    await safeMail(done.email, (t) => ({
      subject: t('Booking confirmed at {venue}', { venue: v.name }),
      venue: v.name, title: t('Your booking is confirmed'), rows: rows(t), ...bookingActions(t, v, id),
    }));
    await notifyTeam(v, done.wasHold ? 'New booking' : 'Payment received', (t) => [...rows(t), player(t)]);
  } else if (done.credit) {
    const credit = done.credit;
    await write('Purchase at {venue}', 'Thanks for your purchase', (t) => [
      { label: t('Purchase'), value: credit.name }, { label: t('Credit'), value: euros(credit.valueCents, t.locale) },
      ...(credit.kind === 'gift' ? [{ label: t('Code to give as a gift'), value: credit.code! }] : []),
    ], 'See my credit', '/credit');
  } else if (done.event) {
    const event = (t: T) => ({ label: t('Event'), value: done.event!.name });
    await write('Sign-up at {venue}', 'You’re signed up', (t) => [event(t), paid(t)], 'See events', '/events');
    await notifyTeam(v, 'New sign-up', (t) => [event(t), player(t)]);
  } else if (done.plan) {
    const plan = (t: T) => ({ label: t('Plan'), value: done.plan!.name });
    await write('You’re now subscribed to {venue}', 'Welcome, you’re subscribed', (t) => [plan(t), { label: t('Monthly fee'), value: euros(done.payment.amountCents, t.locale) }], 'See my subscription', '/members');
    await notifyTeam(v, 'New subscriber', (t) => [plan(t), player(t)]);
  }
}

/**
 * Refunds in Stripe what the site has already recorded as refunded. Called after cancelling or changing something;
 * if Stripe fails, what is pending goes out on the next call. Never throws: what is done is done.
 */
export async function syncRefunds(v: Venue) {
  try {
    // Rows stay locked while the refund is requested, so two at once cannot over-refund
    await withVenue(v.id, async (tx) => {
      const due = await tx.select().from(payment)
        .where(and(isNotNull(payment.stripeIntent), gt(payment.refundedCents, payment.stripeRefundedCents))).for('update');
      for (const p of due) {
        await stripe('refunds', { payment_intent: p.stripeIntent!, amount: p.refundedCents - p.stripeRefundedCents }, { idempotencyKey: `part-${p.id}-${p.refundedCents}`, account: p.stripeAccount });
        await tx.update(payment).set({ stripeRefundedCents: p.refundedCents }).where(eq(payment.id, p.id));
      }
    });
  } catch (error) {
    console.error('refunds', error);
    await alert('Stripe refunds', error);
  }
}
