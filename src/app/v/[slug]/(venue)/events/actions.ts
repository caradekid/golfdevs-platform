'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { syncRefunds } from '@/lib/checkout';
import { leave, signUp } from '@/lib/events';
import { getT } from '@/lib/i18n/server';
import { moneyBack, notifyTeam, safeMail, venueUrl } from '@/lib/notify';
import { euros } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';

export type State = { error?: string };

export async function run(slug: string, op: 'join' | 'leave', id: string, _prev: State, f: FormData): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) redirect(`/sign-in?back=/v/${slug}/events`);
  let next: string | undefined;
  try {
    if (op === 'join') {
      const { paymentId, owed } = await signUp(venue, user.id, id, String(f.get('partner') ?? ''));
      if (paymentId) next = `/v/${slug}/pay/${paymentId}`;
      if (owed) {
        await safeMail(user.email, (t) => ({
          subject: t('Sign-up at {venue}', { venue: venue.name }),
          venue: venue.name, title: t('You’re signed up'),
          rows: [{ label: t('Event'), value: owed.event }, { label: t('To pay at the venue'), value: euros(owed.cents, t.locale) }],
          button: { label: t('See events'), url: venueUrl(venue, '/events') },
        }));
        await notifyTeam(venue, 'New sign-up', (t) => [{ label: t('Event'), value: owed.event }, { label: t('Player'), value: user.email }]);
      }
    } else {
      const gone = await leave(venue, user.id, id);
      await syncRefunds(venue);
      await safeMail(gone.email, (t) => ({
        subject: t('Sign-up cancelled at {venue}', { venue: venue.name }),
        venue: venue.name, title: t('Your sign-up is cancelled'), rows: [{ label: t('Event'), value: gone.event }], text: moneyBack(t, gone.refunded),
        button: { label: t('See events'), url: venueUrl(venue, '/events') },
      }));
      await notifyTeam(venue, 'Event withdrawal', (t) => [{ label: t('Event'), value: gone.event }, { label: t('Player'), value: gone.email }]);
    }
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  if (next) redirect(next);
  revalidatePath(`/v/${slug}/events`);
  return {};
}
