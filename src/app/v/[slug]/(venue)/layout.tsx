import Link from 'next/link';
import Credit from '@/components/credit';
import { getT } from '@/lib/i18n/server';
import { currentUser, venueBySlug } from '@/lib/venue';
import VenueHeader from './venue-header';
import VenueTabs from './venue-nav';
import { WIDTH } from './width';
import { paysAtVenue } from '@/lib/env';
import { withdrawable } from '@/lib/withdrawal';

/** Header and tabs stay put; only what is below changes from one section to another. */
export default async function VenueLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const venue = await venueBySlug((await params).slug);
  const t = await getT();
  const user = await currentUser();
  const canWithdraw = !paysAtVenue(venue) || (!!user && (await withdrawable(venue, user.id)).length > 0);
  return (
    <main className="min-h-dvh">
      <VenueHeader venue={venue} />
      <div className="sticky top-0 z-30 bg-background">
        <div className={WIDTH}><div className="border-b"><VenueTabs slug={venue.slug} /></div></div>
      </div>
      <div className={`${WIDTH} pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))]`}>
        {children}
        <p className="mt-10 mb-0 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
          <Credit />
          {canWithdraw && <Link href={`/v/${venue.slug}/withdraw`} className="text-muted-foreground">{t('Withdraw from contract here')}</Link>}
          {venue.legalName && <Link href={`/v/${venue.slug}/legal`} className="text-muted-foreground">{t('Legal details')}</Link>}
        </p>
      </div>
    </main>
  );
}
