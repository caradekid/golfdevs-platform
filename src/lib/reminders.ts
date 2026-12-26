/** The email the evening before a booking. Run once a day (vercel.json). */
import { and, eq, gte, isNull, lt } from 'drizzle-orm';
import { booking, resource, user, venue } from '@/db/schema';
import { db } from '@/db/client';
import { withVenue } from '@/db/tenant';
import { hasMail } from './env';
import { isLocale, translator } from './i18n';
import { sendMail } from './mail';
import { bookingActions, bookingRows } from './notify';
import { addDays, dayIn, zonedToUtc } from './time';

export async function sendReminders(now = new Date()) {
  let sent = 0;
  let failed = 0;
  for (const v of await db.select().from(venue)) {
    // "Tomorrow" on the venue's clock
    const day = addDays(dayIn(now, v.timezone), 1);
    const due = await withVenue(v.id, (tx) => tx.select({
      id: booking.id, startsAt: booking.startsAt, resourceName: resource.name, email: user.email, locale: user.locale,
    }).from(booking)
      .innerJoin(resource, eq(resource.id, booking.resourceId)).innerJoin(user, eq(user.id, booking.userId))
      .where(and(eq(booking.status, 'confirmed'), isNull(booking.eventId), isNull(booking.remindedAt),
        gte(booking.startsAt, zonedToUtc(day, 0, v.timezone)), lt(booking.startsAt, zonedToUtc(addDays(day, 1), 0, v.timezone)))));
    const mark = (id: string, at: Date | null) => withVenue(v.id, (tx) => tx.update(booking).set({ remindedAt: at })
      .where(and(eq(booking.id, id), at ? isNull(booking.remindedAt) : undefined)).returning({ id: booking.id }));

    for (const b of due) {
      // Marked first, so that two runs at once do not send it twice
      if (!(await mark(b.id, now)).length) continue;
      const locale = isLocale(b.locale) ? b.locale : 'en';
      const t = translator(locale);
      try {
        await sendMail(b.email, t('Your booking at {venue} is tomorrow', { venue: v.name }), {
          venue: v.name, title: t('See you tomorrow'),
          rows: [...bookingRows(t, v, b), ...(v.address ? [{ label: t('Address'), value: v.address }] : [])],
          ...bookingActions(t, v, b.id),
        }, locale);
        sent++;
      } catch (error) {
        console.error('reminder', error);
        await mark(b.id, null); // it can go out on another run
        failed++;
      }
      // The email provider only takes a few per second
      if (hasMail()) await new Promise((done) => setTimeout(done, 500));
    }
  }
  return { sent, failed };
}
