/** "Add to calendar": an .ics file, which iPhone, Mac, Windows and Outlook all open. */
import { createHmac, timingSafeEqual } from 'node:crypto';

// The link works without signing in, so it carries a signature nobody else can make
const sign = (bookingId: string) => createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(`calendar:${bookingId}`).digest('base64url').slice(0, 32);

export const calendarUrl = (venue: { slug: string }, bookingId: string, locale = 'en') =>
  `${process.env.BETTER_AUTH_URL}/api/calendar/${venue.slug}/${bookingId}?k=${sign(bookingId)}&l=${locale}`;

export function validSignature(bookingId: string, key: string) {
  const given = Buffer.from(key), expected = Buffer.from(sign(bookingId));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

export function icsFile(e: { id: string; title: string; place: string; startsAt: Date; endsAt: Date }, now = new Date()) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//golfdevs//bookings//EN', 'BEGIN:VEVENT',
    `UID:${e.id}@golfdevs`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.startsAt)}`, `DTEND:${stamp(e.endsAt)}`,
    `SUMMARY:${escape(e.title)}`, `LOCATION:${escape(e.place)}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
