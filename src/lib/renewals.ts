/** What Stripe tells us about subscriptions after the first month. */
import { eq } from 'drizzle-orm';
import { venue } from '@/db/schema';
import { db } from '@/db/client';
import { invoiceIntent } from './checkout';
import { renewal, subscriber, subscriptionEnded } from './membership';
import { notifyTeam, safeMail } from './notify';
import { stripe } from './stripe';

type Invoice = {
  id: string; billing_reason: string | null; amount_paid: number; hosted_invoice_url: string | null;
  parent: { subscription_details?: { subscription: string } } | null;
  lines: { data: { period: { start: number } }[] };
};
/** `account`: the venue's account it happened in; absent for the platform's own. */
type Event = { type: string; account?: string; data: { object: unknown } };

async function venueOf(subscription: string, account?: string) {
  const { metadata } = await stripe<{ metadata: { venue?: string } }>(`subscriptions/${subscription}`, undefined, { account });
  const [v] = metadata.venue ? await db.select().from(venue).where(eq(venue.slug, metadata.venue)) : [];
  return v && (!account || account === v.stripeAccount) ? v : undefined;
}

export async function subscriptionEvent({ type, account, data }: Event) {
  if (type === 'customer.subscription.deleted') {
    const { id } = data.object as { id: string };
    const v = await venueOf(id, account);
    if (v) await subscriptionEnded(v, id);
    return;
  }
  if (type !== 'invoice.paid' && type !== 'invoice.payment_failed') return;
  const invoice = data.object as Invoice;
  const subscription = invoice.parent?.subscription_details?.subscription;
  // The first month is confirmed by the payment page
  if (!subscription || invoice.billing_reason !== 'subscription_cycle') return;
  const v = await venueOf(subscription, account);
  if (!v) return;
  if (type === 'invoice.paid') {
    const intent = await invoiceIntent(invoice.id, account);
    if (intent) await renewal(v, subscription, new Date(invoice.lines.data[0].period.start * 1000), invoice.amount_paid, intent);
    return;
  }
  const who = await subscriber(v, subscription);
  if (!who) return;
  const url = invoice.hosted_invoice_url;
  await safeMail(who.email, (t) => ({
    subject: t('We couldn’t charge your subscription at {venue}', { venue: v.name }),
    venue: v.name, title: t('Your monthly payment didn’t go through'),
    rows: [{ label: t('Plan'), value: who.plan }],
    ...(url ? { button: { label: t('Pay the fee'), url } } : {}),
  }));
  await notifyTeam(v, 'Subscription payment failed', (t) => [{ label: t('Plan'), value: who.plan }, { label: t('Player'), value: who.email }]);
}
