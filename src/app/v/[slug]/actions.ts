'use server';

import { redirect } from 'next/navigation';
import { book, BookingError, cancel } from '@/lib/bookings';
import { syncRefunds } from '@/lib/checkout';
import { getT } from '@/lib/i18n/server';
import { bookingActions, bookingRows, moneyBack, notifyTeam, safeMail, venueUrl } from '@/lib/notify';
import { euros } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';
import { joinWaiting, leaveWaiting, tellWaiting } from '@/lib/waiting';
import { refresh } from 'next/cache';
import { paysAtVenue } from '@/lib/env';

export type State = { error?: string };

export async function confirmBooking(slug: string, moving: string | undefined, _prev: State, form: FormData): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) return { error: (await getT())('Sign in to book') };
  const req = {
    resourceId: String(form.get('resourceId')),
    day: String(form.get('day')),
    startMin: Number(form.get('startMin')),
    slots: Number(form.get('slots')),
    players: Number(form.get('players')),
  };
  let next: string;
  try {
    const made = await book(venue, user.id, req, moving);
    await syncRefunds(venue);
    if (moving) await tellWaiting(venue);
    if (made.status === 'pending') {
      next = `/v/${slug}/pay/${made.paymentId}`;
    } else {
      const { refunded } = made;
      await safeMail(user.email, (t) => ({
        subject: t(moving ? 'Booking changed at {venue}' : 'Booking confirmed at {venue}', { venue: venue.name }),
        venue: venue.name, title: t(moving ? 'Your booking has changed' : 'Your booking is confirmed'),
        rows: [...bookingRows(t, venue, made), ...(paysAtVenue(venue) && !moving && made.priceCents > 0 ? [{ label: t('To pay at the venue'), value: euros(made.priceCents, t.locale) }] : [])],
        text: moneyBack(t, refunded, made.credited), ...bookingActions(t, venue, made.id),
      }));
      await notifyTeam(venue, moving ? 'Booking changed' : 'New booking', (t) => [...bookingRows(t, venue, made), { label: t('Player'), value: user.email }]);
      next = `/v/${slug}/my-bookings?done=1${refunded ? `&refunded=${refunded}` : ''}${made.credited ? `&credit=${made.credited}` : ''}`;
    }
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  redirect(next);
}

export async function cancelBooking(slug: string, bookingId: string, _prev: State): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) return { error: (await getT())('You need to sign in') };
  let refunded = 0;
  let credited = 0;
  try {
    const gone = await cancel(venue, user.id, bookingId);
    await syncRefunds(venue);
    await tellWaiting(venue);
    refunded = gone.refunded;
    credited = gone.credited;
    // Releasing an unpaid slot is not news to anyone
    if (gone.booking.status === 'confirmed') {
      const item = { resourceName: gone.simName, startsAt: gone.booking.startsAt };
      await safeMail(user.email, (t) => ({
        subject: t('Booking cancelled at {venue}', { venue: venue.name }),
        venue: venue.name, title: t('Your booking is cancelled'), rows: bookingRows(t, venue, item), text: moneyBack(t, refunded, credited),
        button: { label: t('Book another time'), url: venueUrl(venue) },
      }));
      await notifyTeam(venue, 'Booking cancelled', (t) => [...bookingRows(t, venue, item), { label: t('Player'), value: user.email }]);
    }
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  redirect(`/v/${slug}/my-bookings?cancelled=1${refunded ? `&refunded=${refunded}` : ''}${credited ? `&credit=${credited}` : ''}`);
}

export async function setWaiting(slug: string, day: string, startMin: number, join: boolean, _prev: State): Promise<State> {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) return { error: (await getT())('You need to sign in') };
  try {
    await (join ? joinWaiting : leaveWaiting)(venue, user.id, day, startMin);
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  refresh();
  return {};
}
