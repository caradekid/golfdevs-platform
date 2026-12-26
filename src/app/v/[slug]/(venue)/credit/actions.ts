'use server';

import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { buyGift, buyPack, redeem } from '@/lib/credit';
import { getT } from '@/lib/i18n/server';
import { currentUser, venueBySlug } from '@/lib/venue';

export type State = { error?: string };

export async function run(slug: string, op: 'pack' | 'gift' | 'redeem', _prev: State, form: FormData): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) redirect(`/sign-in?back=/v/${slug}/credit`);
  let next: string;
  try {
    if (op === 'pack') next = `/v/${slug}/pay/${(await buyPack(venue, user.id, String(form.get('id')))).paymentId}`;
    else if (op === 'gift') next = `/v/${slug}/pay/${(await buyGift(venue, user.id, Math.round(Number(form.get('euros')) * 100))).paymentId}`;
    else next = `/v/${slug}/credit?redeemed=${await redeem(venue, user.id, String(form.get('code')))}`;
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  redirect(next);
}
