import { eq } from 'drizzle-orm';
import VenueAvatar from '@/components/venue-avatar';
import { venueLogo } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { getT } from '@/lib/i18n/server';
import { proposals } from '@/lib/mcp-write';
import { staffContext } from './context';
import Nav, { type Item } from './nav';
import { setupSteps } from '@/lib/setup';

export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, role, user } = await staffContext(slug);
  const t = await getT();
  const logo = await withVenue(venue.id, async (tx) => (await tx.select({ updatedAt: venueLogo.updatedAt }).from(venueLogo).where(eq(venueLogo.venueId, venue.id)))[0]);
  const base = `/v/${slug}/manage`;
  const waiting = (await proposals(venue, user.id)).length;
  const owner = role === 'owner';
  const toSetUp = owner ? (await setupSteps(venue)).filter((s) => !s.done).length : 0;
  // Daily work, what is sold, how the venue is run
  const groups: Item[][] = [
    [
      // First while something is missing; afterwards it is just where the booking link is
      ...(toSetUp ? [{ href: `${base}/start`, label: `${t('Set up')} (${toSetUp})`, icon: 'setup' as const }] : []),
      ...(owner ? [{ href: `${base}/dashboard`, label: t('Dashboard'), icon: 'dashboard' as const }] : []),
      { href: base, label: t('Calendar'), icon: 'calendar' },
      // Only there when there is something to say yes or no to
      ...(waiting ? [{ href: `${base}/approvals`, label: `${t('Approvals')} (${waiting})`, icon: 'approvals' as const }] : []),
      { href: `${base}/till`, label: t('Till'), icon: 'till' },
      { href: `${base}/clients`, label: t('Clients'), icon: 'clients' },
      { href: `${base}/groups`, label: t('Groups & series'), icon: 'groups' },
      { href: `${base}/events`, label: t('Events'), icon: 'events' },
    ],
    [
      { href: `${base}/members`, label: t('Subscriptions'), icon: 'subscriptions' },
      ...(owner ? [{ href: `${base}/offers`, label: t('Offers'), icon: 'offers' as const }] : []),
    ],
    [
      ...(owner ? [{ href: `${base}/team`, label: t('Team'), icon: 'team' as const }] : []),
      ...(toSetUp ? [] : [{ href: `${base}/start`, label: t('Booking link'), icon: 'link' as const }]),
      { href: `${base}/history`, label: t('History'), icon: 'history' },
      { href: `${base}/integrations`, label: t('Integrations'), icon: 'integrations', also: `${base}/assistant` },
      { href: `${base}/settings`, label: owner ? t('Settings') : t('Closures'), icon: owner ? 'settings' : 'closures' },
    ],
  ];
  const brand = (
    <span className="flex min-w-0 items-center gap-2 px-1">
      <VenueAvatar slug={slug} name={venue.name} logo={logo?.updatedAt} className="size-8 bg-white text-sm text-primary" />
      <span className="truncate text-sm font-semibold">{venue.name}</span>
    </span>
  );
  return (
    <div className="manage">
      <Nav brand={brand} groups={groups} site={`/v/${slug}`} />
      <main>{children}</main>
    </div>
  );
}
