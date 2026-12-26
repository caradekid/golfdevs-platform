import Link from 'next/link';
import { getT } from '@/lib/i18n/server';
import { venueBySlug } from '@/lib/venue';
import VenueHeader from './venue-header';
import VenueTabs from './venue-nav';
import { WIDTH } from './width';

/** Header and tabs stay put; only what is below changes from one section to another. */
export default async function VenueLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const venue = await venueBySlug((await params).slug);
  const t = await getT();
  return (
    <main className="min-h-dvh">
      <VenueHeader venue={venue} />
      <div className="sticky top-0 z-30 bg-background">
        <div className={WIDTH}><div className="border-b"><VenueTabs slug={venue.slug} packs={!venue.payAtVenue} /></div></div>
      </div>
      <div className={`${WIDTH} pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))]`}>
        {children}
        {venue.legalName && <p className="mt-10 mb-0 text-sm"><Link href={`/v/${venue.slug}/legal`} className="text-muted-foreground">{t('Legal details')}</Link></p>}
      </div>
    </main>
  );
}
