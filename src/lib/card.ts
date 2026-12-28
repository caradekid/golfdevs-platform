/**
 * A subscriber replaces the card Stripe charges every month. The card is typed on Stripe's page; here we only tell the
 * subscription which one to use from now on.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { membership } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { BookingError, type Venue } from './bookings';
import { stripeKey } from './env';
import type { Locale } from './i18n';
import { venueUrl } from './notify';
import { stripe } from './stripe';

/** Stripe's page to type the new card. */
export async function startCardChange(v: Venue, userId: string, language: Locale = 'en') {
  const [m] = await withVenue(v.id, (tx) => tx.select().from(membership)
    .where(and(eq(membership.userId, userId), eq(membership.status, 'active'), isNull(membership.endsAt))));
  if (!m?.stripeSubscription || !stripeKey()) throw new BookingError('You do not have an active subscription');
  const account = m.stripeAccount;
  const back = venueUrl(v, '/members');
  try {
    const { customer } = await stripe<{ customer: string }>(`subscriptions/${m.stripeSubscription}`, undefined, { account });
    const session = await stripe<{ url: string }>('checkout/sessions', {
      mode: 'setup', customer, currency: 'eur', allowed_payment_method_types: ['card'],
      locale: language === 'en' ? 'en' : 'es',
      success_url: `${back}?card={CHECKOUT_SESSION_ID}`, cancel_url: back,
      metadata: { venue: v.slug, subscription: m.stripeSubscription },
    }, { account });
    return session.url;
  } catch (error) {
    console.error('stripe', error);
    throw new BookingError('Couldn’t reach the payment provider. Try again in a moment.');
  }
}

/**
 * Called by the Stripe webhook and the player's return (then with `userId`). True once the subscription uses the card.
 */
export async function finishCardChange(v: Venue, sessionId: string, { userId, account }: { userId?: string; account?: string | null }) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return false;
  const session = await stripe<{ created: number; mode: string; status: string; metadata?: { venue?: string; subscription?: string }; setup_intent?: { payment_method: string | null } }>(
    `checkout/sessions/${sessionId}?expand[]=setup_intent`, undefined, { account });
  const { venue, subscription } = session.metadata ?? {};
  const card = session.setup_intent?.payment_method;
  if (session.mode !== 'setup' || session.status !== 'complete' || venue !== v.slug || !subscription || !card) return false;
  const [m] = await withVenue(v.id, (tx) => tx.select().from(membership).where(eq(membership.stripeSubscription, subscription)));
  if (!m || m.stripeAccount !== (account ?? null) || (userId && m.userId !== userId)) return false;
  // An old return link or a late webhook must not bring a replaced card back
  const { metadata } = await stripe<{ metadata: { card_at?: string } }>(`subscriptions/${subscription}`, undefined, { account });
  const last = Number(metadata.card_at ?? 0);
  if (session.created <= last) return session.created === last;
  await stripe(`subscriptions/${subscription}`, { default_payment_method: card, metadata: { card_at: String(session.created) } }, { account });
  return true;
}
