import Link from 'next/link';
import { getT } from '@/lib/i18n/server';
import { roleOf } from '@/lib/staff';
import { currentUser, venueBySlug } from '@/lib/venue';
import VenueMenu from './venue-menu';

/** Your bookings in sight; the rest about you, in a short menu. */
export default async function VenueAccount({ slug }: { slug: string }) {
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();
  const role = user ? await roleOf(venue, user.id) : null;
  const links = user
    ? [{ href: '/account', label: t('Your data and privacy') }, ...(role ? [{ href: `/v/${slug}/manage`, label: t('Manage') }] : [])]
    : [{ href: `/sign-in?back=/v/${slug}`, label: t('Sign in') }, { href: '/privacy', label: t('Privacy') }, { href: '/terms', label: t('Terms') }];
  return (
    <div className="flex flex-none items-center gap-2">
      {user && <Link href={`/v/${slug}/my-bookings`} className="flex h-11 items-center rounded-full border bg-background px-4 text-sm font-medium whitespace-nowrap text-foreground no-underline transition-shadow hover:shadow-md">{t('My bookings')}</Link>}
      <VenueMenu links={links} />
    </div>
  );
}
