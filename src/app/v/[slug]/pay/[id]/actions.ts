'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { alert } from '@/lib/alerts';
import { payOnSite } from '@/lib/checkout';
import { onlinePayments, stripeKey } from '@/lib/env';
import { getT } from '@/lib/i18n/server';
import { allowCode, TOO_MANY_CODES } from '@/lib/throttle';
import { currentUser, venueBySlug } from '@/lib/venue';

export type State = { error?: string };
type Order = { code?: string; useCredit?: boolean; addons?: string[]; expected?: number };

export async function pay(slug: string, paymentId: string, outcome: 'ok' | 'rejected', order: Order, _prev: State): Promise<State> {
  const t = await getT();
  const venue = await venueBySlug(slug);
  if (!onlinePayments(venue)) return { error: t('Payments here are made at the venue') };
  if (outcome === 'rejected') return { error: t('Your card was declined. Nothing has been charged; try again.') };
  const user = await currentUser();
  if (order.code && !(await allowCode(await headers()))) return { error: t(TOO_MANY_CODES) };
  const choice = { code: order.code, useCredit: order.useCredit, userId: user?.id, addons: order.addons };
  let next = `/v/${slug}/pay/${paymentId}`;
  try {
    next = (await payOnSite(venue, paymentId, choice, order.expected, new Date(), t.locale)) ?? next;
  } catch (error) {
    if (error instanceof BookingError) return { error: t(error.english, error.vars) };
    if (!stripeKey()) throw error;
    console.error('stripe', error);
    await alert('Stripe charge', error);
    return { error: t('Couldn’t open the payment. Try again in a moment.') };
  }
  redirect(next);
}
