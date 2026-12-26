import { asc, eq } from 'drizzle-orm';
import { ChevronDown, ChevronLeft, MapPin } from 'lucide-react';
import Link from 'next/link';
import { openingHours, venueLogo, venuePhoto } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import type { Venue } from '@/lib/bookings';
import VenueAvatar from '@/components/venue-avatar';
import { getT } from '@/lib/i18n/server';
import { publicResources } from '@/lib/venue';
import { addDays, dayIn, dayLabel, hhmm, weekdayOf } from '@/lib/time';
import VenueAccount from './venue-account';
import { WIDTH } from './width';

const clock = (m: number) => hhmm(m % 1440);

/** Who the venue is: photo, name, what is there, where it is. Details stay folded. */
export default async function VenueHeader({ venue }: { venue: Venue }) {
  const t = await getT();
  const today = dayIn(new Date(), venue.timezone);
  const sims = await publicResources(venue);
  const { hours, photo, logo } = await withVenue(venue.id, async (tx) => ({
    hours: await tx.select().from(openingHours).orderBy(asc(openingHours.weekday)),
    photo: (await tx.select({ updatedAt: venuePhoto.updatedAt }).from(venuePhoto).where(eq(venuePhoto.venueId, venue.id)))[0],
    logo: (await tx.select({ updatedAt: venueLogo.updatedAt }).from(venueLogo).where(eq(venueLogo.venueId, venue.id)))[0],
  }));
  const open = hours.find((h) => h.weekday === weekdayOf(today));
  const weekday = (d: number) => dayLabel(addDays('2024-01-07', d), { weekday: 'long' }, t.locale); // that date is a Sunday

  return (
    <header className={`${WIDTH} pt-3 sm:pt-4`}>
      <div className="relative">
        {photo
          // Served by this site and already resized
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={`/v/${venue.slug}/photo?v=${photo.updatedAt.getTime()}`} alt="" className="h-24 w-full rounded-2xl object-cover sm:h-40" />
          : <div aria-hidden className="h-16 w-full rounded-2xl bg-accent sm:h-28" />}
        <Link href="/" aria-label={t('Other venues')} className="absolute top-3 left-3 flex size-11 items-center justify-center rounded-full border bg-background text-foreground no-underline transition-shadow hover:shadow-md">
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
        <div className="absolute top-3 right-3"><VenueAccount slug={venue.slug} /></div>
      </div>
      <div className="mt-3 flex items-center gap-3 sm:mt-4">
        <VenueAvatar slug={venue.slug} name={venue.name} logo={logo?.updatedAt} className="size-12 sm:size-14" />
        <div className="min-w-0">
          <h1 className="m-0 text-xl leading-tight font-semibold sm:text-3xl">{venue.name}</h1>
          <p className="m-0 mt-0.5 text-sm text-muted-foreground">
            {open ? t('Today {from}–{to}', { from: clock(open.opensMin), to: clock(open.closesMin) }) : t('Closed today')}
          </p>
        </div>
      </div>
      {/* Address and details on one line, so the hours to book stay in view */}
      <div className="mt-1 flex flex-wrap items-start gap-x-6 text-sm">
      {venue.address && (
        <p className="m-0">
          <a className="inline-flex min-h-10 items-center gap-1" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.address)}`} target="_blank" rel="noreferrer">
            <MapPin aria-hidden className="size-4 flex-none" />{venue.address}
          </a>
        </p>
      )}
      <details className="group">
        <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">
          {t('About the club')}
          <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-3 pb-3">
          <dl className="m-0 grid grid-cols-[auto_auto] justify-start gap-x-6 gap-y-1">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => {
              const h = hours.find((x) => x.weekday === d);
              return (
                <div key={d} className="contents">
                  <dt className="text-muted-foreground first-letter:uppercase">{weekday(d)}</dt>
                  <dd className="m-0 tabular-nums">{h ? `${clock(h.opensMin)}–${clock(h.closesMin)}` : t('Closed')}</dd>
                </div>
              );
            })}
          </dl>
          <p className="m-0">{t('Free cancellation up to {hours} hours before.', { hours: venue.cancelNoticeHours })}</p>
          <p className="m-0 text-muted-foreground">{sims.map((s) => s.name).join(', ')}</p>
        </div>
      </details>
      </div>
    </header>
  );
}
