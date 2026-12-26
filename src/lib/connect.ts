/**
 * Each venue gets paid into its own Stripe account (Stripe Connect). Stripe asks the venue for its details and bank
 * account on its own pages; we only keep the account's id and whether it can take cards yet.
 */
import { eq } from 'drizzle-orm';
import { venue } from '@/db/schema';
import { BookingError, type Venue } from './bookings';
import { stripeKey } from './env';
import { as, log, owner } from './staff';
import { stripeV2 } from './stripe';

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
