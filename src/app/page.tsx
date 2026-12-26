import { CircleUserRound, MapPin } from 'lucide-react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { asc } from 'drizzle-orm';
import VenueAvatar from '@/components/venue-avatar';
import LanguageSelect from '@/components/language-select';
import { Button, buttonVariants } from '@/components/ui/button';
import { db } from '@/db/client';
import { venue, venueLogo, venuePhoto } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { auth } from '@/lib/auth';
import { getT } from '@/lib/i18n/server';
import { isPlatformAdmin } from '@/lib/platform';
import { cn } from '@/lib/utils';

async function signOut() {
  'use server';
  await auth.api.signOut({ headers: await headers() });
  redirect('/');
}

export default async function Home({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const session = await auth.api.getSession({ headers: await headers() });
  const t = await getT();
  const venues = await Promise.all((await db.select().from(venue).orderBy(asc(venue.name))).map(async (v) => ({
    ...v,
    photo: (await withVenue(v.id, (tx) => tx.select({ updatedAt: venuePhoto.updatedAt }).from(venuePhoto)))[0],
    logo: (await withVenue(v.id, (tx) => tx.select({ updatedAt: venueLogo.updatedAt }).from(venueLogo)))[0],
  })));
  return (
    <main className="fade-in mx-auto max-w-5xl px-4 pt-3 pb-8 sm:px-6 sm:pt-4">
      <div className="mb-6 flex min-h-11 items-center justify-end">
        {session ? (
          <details className="relative text-sm">
            <summary aria-label={t('Your account')} className="flex h-11 cursor-pointer list-none items-center rounded-full border px-3 [&::-webkit-details-marker]:hidden">
              <CircleUserRound aria-hidden className="size-6 text-muted-foreground" />
            </summary>
            <form action={signOut} className="rise absolute right-0 z-10 m-0 mt-2 w-max rounded-xl border bg-popover p-3 shadow-md">
              <p className="m-0 mb-2 text-muted-foreground">{session.user.email}</p>
              <p className="m-0 mb-2"><Link href="/account">{t('Your data and privacy')}</Link></p>
              {isPlatformAdmin(session.user.email) && <p className="m-0 mb-2"><Link href="/new-venue">{t('Add a venue')}</Link></p>}
              <Button type="submit" variant="outline" className="h-10 w-full rounded-lg">{t('Sign out')}</Button>
            </form>
          </details>
        ) : (
          <Link className={cn(buttonVariants({ variant: 'outline' }), 'h-11 rounded-full px-5 text-foreground no-underline')} href="/sign-in">{t('Sign in')}</Link>
        )}
      </div>

      {deleted && <p className="m-0 mb-4 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">{t('Your account has been deleted.')}</p>}
      <h1 className="m-0 mb-4 text-2xl font-semibold">{t('Where do you want to play?')}</h1>
      {venues.length === 0 && <p className="text-muted-foreground">{t('There are no venues yet.')}</p>}
      <div className="grid gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
        {venues.map((v) => (
          <Link key={v.id} href={`/v/${v.slug}`} className="group text-foreground no-underline">
            {v.photo
              // Served by this site and already resized
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={`/v/${v.slug}/photo?v=${v.photo.updatedAt.getTime()}`} alt="" className="aspect-[4/3] w-full rounded-2xl object-cover" />
              : <span aria-hidden className="block aspect-[4/3] w-full rounded-2xl bg-accent" />}
            <span className="mt-3 flex items-center gap-3">
              <VenueAvatar slug={v.slug} name={v.name} logo={v.logo?.updatedAt} className="size-11 text-base" />
              <span className="min-w-0">
                <span className="block font-semibold group-hover:underline">{v.name}</span>
                {v.address && <span className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin aria-hidden className="size-4 flex-none" /><span className="truncate">{v.address}</span></span>}
              </span>
            </span>
          </Link>
        ))}
      </div>
      <p className="mt-8 flex justify-center gap-4 text-sm">
        <Link href="/privacy" className="text-muted-foreground">{t('Privacy')}</Link>
        <Link href="/terms" className="text-muted-foreground">{t('Terms')}</Link>
        {/* AGPL: whoever uses the site over the network can get its code */}
        {process.env.SOURCE_URL && <a href={process.env.SOURCE_URL} className="text-muted-foreground">{t('Source code')}</a>}
      </p>
      <div className="mt-2 flex justify-center"><LanguageSelect className="text-sm text-muted-foreground" /></div>
    </main>
  );
}
