import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { user } from '@/db/schema';
import type { Venue } from './bookings';
import { calendarUrl } from './calendar';
import type { Mail } from './email-template';
import { INTL, isLocale, translator, type Locale, type T } from './i18n';
import { sendMail } from './mail';
import { teamEmails } from './staff';
import { euros } from './time';

/** A message written for whoever reads it. */
export type Write = (t: T) => Mail & { subject: string };

/** The language a person uses on the site; English if we do not know it. */
export async function localeOf(email: string): Promise<Locale> {
  const [found] = await db.select({ locale: user.locale }).from(user).where(eq(user.email, email.trim().toLowerCase()));
  return isLocale(found?.locale) ? found.locale : 'en';
}

/** An email failure must not undo or hide what is already done: log it and carry on. */
export async function safeMail(to: string, write: Write) {
  try {
    const locale = await localeOf(to);
    const { subject, ...mail } = write(translator(locale));
    await sendMail(to, subject, mail, locale);
  } catch (error) {
    console.error('Could not send the email', error);
  }
}

/** Address of a venue's page on the site. */
export const venueUrl = (venue: Pick<Venue, 'slug'>, path = '') => `${process.env.BETTER_AUTH_URL}/v/${venue.slug}${path}`;

/** The team's notices: what happened, with a button to the calendar. `subject` is in English and gets translated. */
export async function notifyTeam(venue: Venue, subject: string, rows: (t: T) => NonNullable<Mail['rows']>) {
  try {
    for (const email of await teamEmails(venue)) {
      await safeMail(email, (t) => ({
        subject: t('{what} at {venue}', { what: t(subject), venue: venue.name }),
        venue: venue.name, title: t(subject), rows: rows(t), button: { label: t('Open calendar'), url: venueUrl(venue, '/manage') },
      }));
    }
  } catch (error) {
    console.error('Could not notify the team', error);
  }
}

export const when = (venue: Venue, date: Date, locale: Locale = 'en') =>
  date.toLocaleString(INTL[locale], { timeZone: venue.timezone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export const payUrl = (venue: Venue, paymentId: string) => venueUrl(venue, `/pay/${paymentId}`);

export const bookingRows = (t: T, venue: Venue, b: { resourceName: string; startsAt: Date }) =>
  [{ label: t('When'), value: when(venue, b.startsAt, t.locale) }, { label: t('Simulator'), value: b.resourceName }];

/** What comes back after cancelling or changing something, if anything. */
export const moneyBack = (t: T, refunded?: number, credited?: number, atVenue = false) => [
  !!refunded && t(atVenue ? 'You’ll be refunded {amount} at the venue.' : 'You’ll be refunded {amount}.', { amount: euros(refunded, t.locale) }),
  !!credited && t('{amount} goes back to your credit.', { amount: euros(credited, t.locale) }),
];

/** A confirmed booking's actions: put it on the calendar, or go to it. */
export const bookingActions = (t: T, venue: Venue, bookingId: string) => ({
  button: { label: t('Add to calendar'), url: calendarUrl(venue, bookingId, t.locale) },
  links: [{ label: t('View my bookings'), url: venueUrl(venue, '/my-bookings') }],
});

/** Customer notices when the team changes their booking, from the site or an assistant. */
export const bookedMail = (venue: Venue, email: string, made: { id: string; resourceName: string; startsAt: Date }, payLink?: string) =>
  safeMail(email, (t) => ({
    subject: t('Booking confirmed at {venue}', { venue: venue.name }),
    venue: venue.name, title: t('Your booking is confirmed'), rows: bookingRows(t, venue, made),
    ...(payLink ? { button: { label: t('Pay now'), url: payLink } } : bookingActions(t, venue, made.id)),
  }));

export const movedMail = (venue: Venue, moved: { id: string; email: string; resourceName: string; startsAt: Date }) =>
  safeMail(moved.email, (t) => ({
    subject: t('Your booking at {venue} has changed', { venue: venue.name }),
    venue: venue.name, title: t('Your booking has changed'), text: [t('This is the new time and place.')], rows: bookingRows(t, venue, moved),
    ...bookingActions(t, venue, moved.id),
  }));

export function cancelledMail(venue: Venue, gone: { email: string; refunded: number; credited: number; method?: string | null ; deskRefund?: number}) {
  return safeMail(gone.email, (t) => ({
    subject: t('Your booking at {venue} has been cancelled', { venue: venue.name }),
    venue: venue.name, title: t('Your booking has been cancelled'),
    text: [t('The venue has cancelled your booking.'), ...moneyBack(t, gone.refunded, gone.credited, gone.method === 'venue'), ...moneyBack(t, gone.deskRefund, 0, true)],
    button: { label: t('Book another time'), url: venueUrl(venue) },
  }));
}
