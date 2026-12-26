'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { alert } from '@/lib/alerts';
import { confirmationMails, startCheckout } from '@/lib/checkout';
import { stripeKey } from '@/lib/env';
import { getT } from '@/lib/i18n/server';
import { settle, simulatedPayments } from '@/lib/payments';
import { allowCode, TOO_MANY_CODES } from '@/lib/throttle';
import { currentUser, venueBySlug } from '@/lib/venue';

export type State = { error?: string };
type Order = { code?: string; useCredit?: boolean; addons?: string[]; expected?: number };

export async function pay(slug: string, paymentId: string, outcome: 'ok' | 'rejected', order: Order, _prev: State): Promise<State> {
  const t = await getT();
  if (!simulatedPayments()) return { error: t('Payment isn’t available yet') };
  if (outcome === 'rejected') return { error: t('Your card was declined. Nothing has been charged; try again.') };
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (order.code && !(await allowCode(await headers()))) return { error: t(TOO_MANY_CODES) };
  const choice = { code: order.code, useCredit: order.useCredit, userId: user?.id, addons: order.addons };
  let next = `/v/${slug}/pay/${paymentId}`;
  try {
    const checkout = stripeKey() ? await startCheckout(venue, paymentId, choice, order.expected, new Date(), t.locale) : null;
    if (checkout) next = checkout;
    else await confirmationMails(venue, await settle(venue, paymentId, new Date(), choice, order.expected));
  } catch (error) {
    if (error instanceof BookingError) return { error: t(error.english, error.vars) };
    if (!stripeKey()) throw error;
    console.error('stripe', error);
    await alert('Stripe charge', error);
    return { error: t('Couldn’t open the payment. Try again in a moment.') };
  }
  redirect(next);
}
