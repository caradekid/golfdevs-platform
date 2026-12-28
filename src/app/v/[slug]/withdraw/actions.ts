'use server';

import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { syncRefunds } from '@/lib/checkout';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { notifyTeam, safeMail, venueUrl } from '@/lib/notify';
import { euros } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';
import { withdraw } from '@/lib/withdrawal';

export type State = { error?: string };

export async function confirmWithdrawal(slug: string, paymentId: string, _prev: State): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) return { error: (await getT())('You need to sign in') };
  const now = new Date();
  try {
    const gone = await withdraw(venue, user.id, paymentId, now);
    await syncRefunds(venue);
    // The acknowledgement the law asks for: what was withdrawn and exactly when
    await safeMail(user.email, (t) => ({
      subject: t('We’ve received your withdrawal at {venue}', { venue: venue.name }),
      venue: venue.name, title: t('Your withdrawal is confirmed'),
      rows: [
        { label: t('Purchase'), value: gone.name },
        { label: t('Paid'), value: euros(gone.paidCents, t.locale) },
        { label: t('Refund'), value: euros(gone.refundCents, t.locale) },
        { label: t('Withdrawn on'), value: now.toLocaleString(INTL[t.locale], { timeZone: venue.timezone, dateStyle: 'long', timeStyle: 'medium' }) },
        { label: t('Name'), value: gone.buyer.name || user.email },
        { label: t('Email'), value: user.email },
      ],
      text: [t('The refund goes back to the card you paid with.')],
      button: { label: t('Book another time'), url: venueUrl(venue) },
    }));
    await notifyTeam(venue, 'Purchase withdrawn', (t) => [
      { label: t('Purchase'), value: gone.name }, { label: t('Player'), value: user.email }, { label: t('Refund'), value: euros(gone.refundCents, t.locale) },
      ...(gone.upcoming ? [{ label: t('Upcoming bookings at the subscriber price'), value: String(gone.upcoming) }] : []),
    ]);
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  redirect(`/v/${slug}/withdraw?done=1`);
}
