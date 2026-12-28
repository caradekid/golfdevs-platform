import Link from 'next/link';
import { availability, occupancy } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { addDays, dayIn } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';
import { waitingOn } from '@/lib/waiting';
import DayStrip from './day-strip';
import Grid from './grid';
import { paysAtVenue } from '@/lib/env';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ day?: string; move?: string }> };

export default async function VenuePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { day: asked, move } = await searchParams;
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();

  const now = new Date();
  const today = dayIn(now, venue.timezone);
  const days = Array.from({ length: venue.maxAdvanceDays + 1 }, (_, i) => addDays(today, i));
  const moving = move && /^[0-9a-f-]{36}$/.test(move) ? move : undefined;
  const loads = await occupancy(venue, days, moving, now);
  // Only a day on offer; otherwise, the first one with something free
  const day = asked && days.includes(asked) ? asked : loads.find((l) => l.free > 0)?.day ?? today;
  const data = await availability(venue, day, user?.id, moving, now);
  const waits = user ? await waitingOn(venue, user.id, day) : [];

  return (
    <>
      {moving && <p className="m-0 mb-4 rounded-xl bg-accent px-4 py-3 text-sm">{t('Pick the new slot. Your current booking stays until you confirm.')} <Link href={`/v/${slug}/my-bookings`}>{t('Keep as is')}</Link></p>}
      <DayStrip slug={slug} day={day} today={today} loads={loads} moving={moving} />
      {data.closedReason ? (
        <p className="fade-in m-0 py-12 text-center text-muted-foreground">{['Closed', 'Closed on this day'].includes(data.closedReason) ? t(data.closedReason) : data.closedReason}</p>
      ) : (
        <Grid key={day} slug={slug} day={day} slotMinutes={venue.slotMinutes} resources={data.resources} slots={data.slots} signedIn={!!user} moving={moving} waits={waits} payAtVenue={paysAtVenue(venue)} />
      )}
    </>
  );
}
