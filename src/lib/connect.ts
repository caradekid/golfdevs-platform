/**
 * Each venue gets paid into its own Stripe account (Stripe Connect). Stripe asks the venue for its details and bank
 * account on its own pages; we only keep the account's id and whether it can take cards yet.
 */
import { and, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import { membership, payment, venue } from '@/db/schema';
import { BookingError, type Venue } from './bookings';
import { stripeKey } from './env';
import { as, log, owner } from './staff';
import { stripe, stripeV2 } from './stripe';

const unreachable = (error: unknown): never => {
  console.error('stripe connect', error);
  throw new BookingError('Couldn’t reach the payment provider. Try again in a moment.');
};

/** The Stripe page where the owner fills in the venue's details. Creates the account the first time. */
export async function connectStripe(v: Venue, actorId: string, email: string) {
  if (!stripeKey()) throw new BookingError('Payment isn’t available yet');
  const account = await as(v, actorId, owner, async (tx) => {
    // Locked so that two clicks do not make two accounts
    const [current] = await tx.select({ id: venue.stripeAccount }).from(venue).where(eq(venue.id, v.id)).for('update');
    if (current.id) return current.id;
    const made = await stripeV2<{ id: string }>('core/accounts', {
      contact_email: email, display_name: v.name, dashboard: 'full', identity: { country: 'es' },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      defaults: { currency: 'eur', responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
    }).catch(unreachable);
    await tx.update(venue).set({ stripeAccount: made.id }).where(eq(venue.id, v.id));
    await log(tx, v, actorId, 'Stripe account created', made.id);
    return made.id;
  });
  const back = `${process.env.BETTER_AUTH_URL}/v/${v.slug}/manage/integrations/stripe`;
  const link = await stripeV2<{ url: string }>('core/account_links', {
    account, use_case: { type: 'account_onboarding', account_onboarding: { return_url: back, refresh_url: back } },
  }).catch(unreachable);
  return link.url;
}

/** Whether cards can be taken already. Asks Stripe until the answer is yes. */
export async function stripeStatus(v: Venue, actorId: string): Promise<'none' | 'unfinished' | 'ready'> {
  if (!v.stripeAccount) return 'none';
  if (v.stripeReady) return 'ready';
  try {
    const found = await stripeV2<{ configuration?: { merchant?: { capabilities?: { card_payments?: { status: string } } } } }>(
      `core/accounts/${v.stripeAccount}?include[0]=configuration.merchant`);
    if (found.configuration?.merchant?.capabilities?.card_payments?.status !== 'active') return 'unfinished';
  } catch (error) {
    console.error('stripe connect', error);
    return 'unfinished';
  }
  await as(v, actorId, owner, async (tx) => {
    await tx.update(venue).set({ stripeReady: true }).where(eq(venue.id, v.id));
    await log(tx, v, actorId, 'Stripe connected', v.stripeAccount!);
  });
  return 'ready';
}

/**
 * The venue stops being paid into this account. The account itself stays in Stripe, and what was charged there can
 * still be refunded from the site. Subscriptions that would keep charging it have to be ended first.
 */
export async function disconnectStripe(v: Venue, actorId: string) {
  const open = await as(v, actorId, owner, async (tx) => {
    const [current] = await tx.select({ id: venue.stripeAccount }).from(venue).where(eq(venue.id, v.id)).for('update');
    const account = current.id;
    if (!account) return undefined;
    const charging = await tx.select({ id: membership.id }).from(membership).where(and(
      eq(membership.status, 'active'), isNull(membership.endsAt), isNotNull(membership.stripeSubscription), eq(membership.stripeAccount, account)));
    if (charging.length) throw new BookingError('Subscriptions still charging this account: {count}. End them first', { count: charging.length });
    // Cancelled but still in its paid month: Stripe may be retrying a charge we would no longer hear about
    const ending = await tx.select({ id: membership.stripeSubscription }).from(membership).where(and(
      eq(membership.status, 'active'), gt(membership.endsAt, new Date()), isNotNull(membership.stripeSubscription), eq(membership.stripeAccount, account)));
    for (const { id } of ending) {
      const { data } = await stripe<{ data: unknown[] }>(`invoices?subscription=${id}&status=open`, undefined, { account }).catch(unreachable);
      if (data.length) throw new BookingError('Stripe is still trying to collect a subscription fee. Try again later, or cancel that charge in Stripe');
    }
    const sessions = await tx.select({ id: payment.stripeSession }).from(payment)
      .where(and(eq(payment.status, 'pending'), eq(payment.stripeAccount, account), isNotNull(payment.stripeSession)));
    await tx.update(venue).set({ stripeAccount: null, stripeReady: false }).where(eq(venue.id, v.id));
    await log(tx, v, actorId, 'Stripe disconnected', account);
    return { account, sessions };
  });
  // Payment pages left open are closed. One paid anyway is refunded when Stripe tells us
  for (const s of open?.sessions ?? []) {
    await stripe(`checkout/sessions/${s.id}/expire`, {}, { account: open!.account }).catch((error) => console.error('stripe', error));
  }
}
