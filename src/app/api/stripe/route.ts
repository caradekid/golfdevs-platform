import { completeCheckout, syncRefunds } from '@/lib/checkout';
import { stripeKey } from '@/lib/env';
import { subscriptionEvent } from '@/lib/renewals';
import { sendSalesSoon } from '@/lib/send-sales';
import { signedByStripe } from '@/lib/stripe';
import { venueBySlug } from '@/lib/venue';

/** Stripe webhook: someone has paid, or a subscription has renewed, failed or ended. On failure it responds with an error and Stripe retries. */
export async function POST(request: Request) {
  const raw = await request.text();
  // Stripe signs what happens in the venues' accounts with a secret of its own
  const header = request.headers.get('stripe-signature') ?? '';
  const signed = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET]
    .some((secret) => signedByStripe(raw, header, secret ?? ''));
  if (!stripeKey() || !signed) {
    return new Response('Invalid signature', { status: 400 });
  }
  const event = JSON.parse(raw);
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const { paymentId } = await completeCheckout(String(event.data.object.id), new Date(), event.account);
    const slug = event.data.object.metadata?.venue;
    if (paymentId && slug) {
      const venue = await venueBySlug(slug);
      await syncRefunds(venue);
      sendSalesSoon(venue);
    }
  }
  await subscriptionEvent(event);
  return Response.json({ received: true });
}
