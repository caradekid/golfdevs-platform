import { INTL, type Locale } from './i18n';

// Dates as "YYYY-MM-DD" and times as minutes since midnight, always in the venue's zone

function offsetMs(instant: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(instant).map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(instant / 1000) * 1000;
}

/** The real instant of a local time. Allows for daylight saving. */
export function zonedToUtc(day: string, minutes: number, timeZone: string): Date {
  const wall = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  const guess = wall - offsetMs(wall, timeZone);
  return new Date(wall - offsetMs(guess, timeZone));
}

export const dayIn = (instant: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Deleted accounts stay in the database with a placeholder email: on screen we just say so. */
/** A client booked by phone has a stand-in address: `.invalid` never receives anything. */
export const NO_EMAIL = '@no-email.invalid';
export const hasEmail = (email: string) => !email.endsWith(NO_EMAIL);
/** What identifies someone in a report: their email, or their name when they gave none. */
export const contact = (email: string, name: string) => (hasEmail(email) ? email : name);

export const person = (email: string) => (email.endsWith('@borrado.invalid') ? 'deleted account' : hasEmail(email) ? email : 'No email');

export const euros = (cents: number, locale: Locale = 'en') =>
  (cents / 100).toLocaleString(locale === 'en' ? 'en-IE' : INTL[locale], { style: 'currency', currency: 'EUR' });
export const dayLabel = (day: string, options: Intl.DateTimeFormatOptions, locale: Locale = 'en') =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(INTL[locale], { ...options, timeZone: 'UTC' });
