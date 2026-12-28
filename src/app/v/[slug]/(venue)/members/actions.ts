'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { startCardChange } from '@/lib/card';
import { buyMembership, setLeaving } from '@/lib/membership';
import { currentUser, venueBySlug } from '@/lib/venue';

export type State = { error?: string };

export async function run(slug: string, op: 'join' | 'leave' | 'stay' | 'card', id: string, _prev: State): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) redirect(`/sign-in?back=/v/${slug}/members`);
  let next: string | undefined;
  try {
    if (op === 'join') next = `/v/${slug}/pay/${(await buyMembership(venue, user.id, id)).paymentId}`;
    else if (op === 'card') next = await startCardChange(venue, user.id, (await getT()).locale);
    else await setLeaving(venue, user.id, op === 'leave');
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  if (next) redirect(next);
  revalidatePath(`/v/${slug}/members`);
  return {};
}
