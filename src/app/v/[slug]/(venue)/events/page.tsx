import Link from 'next/link';
import Card from '@/components/card';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { eventWhen } from '@/lib/event-text';
import { listEvents } from '@/lib/events';
import { getT } from '@/lib/i18n/server';
import { euros } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';
import SignupForm from './form';

const SHOWN = 9;

export default async function Events({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();
  const events = await listEvents(venue, user?.id);
  const card = (e: (typeof events)[number]) => {
    const price = e.priceCents ? euros(e.priceCents, t.locale) : t('Free');
    return (
      <Card
        key={e.id}
        header={<>
          <strong className="block">{e.name}</strong>
          <span className="block text-sm text-muted-foreground">{eventWhen(e, t)}</span>
          <span className="flex flex-wrap gap-x-3 text-sm">
            <span>{e.perSignup === 2 ? t('{price} per pair', { price }) : price}</span>
            {e.membersOnly && <span>{t('subscribers only')}</span>}
            {/* Places only matter when few are left */}
            {!e.mine && e.left === 0 && <span>{t('full')}</span>}
            {!e.mine && e.left > 0 && e.left <= 3 && <span className="text-destructive">{e.left === 1 ? t('1 place left') : t('{count} places left', { count: e.left })}</span>}
          </span>
        </>}
        details={<>
          {e.description && <p className="m-0">{e.description}</p>}
          <p className="m-0 text-muted-foreground">
            {e.instructor && <>{t('Lesson with {name}', { name: e.instructor })}<br /></>}
            {e.location ?? e.sims.join(', ')}<br />
            {t(e.perSignup === 2 ? '{capacity} pair places, {left} free' : '{capacity} places, {left} free', { capacity: e.capacity, left: e.left })}
          </p>
          {e.mine && <SignupForm slug={slug} op="leave" id={e.mine.id} label={e.mine.status === 'pending' ? t('Release place') : t('Withdraw from event')} />}
        </>}
      >
        {e.mine?.status === 'confirmed' && (
          <p className="m-0 rounded-lg bg-accent px-3 py-1.5 text-sm text-accent-foreground">{e.mine.partnerName ? t('You’re in with {name}', { name: e.mine.partnerName }) : t('You’re in')}</p>
        )}
        {e.mine?.status === 'pending' && (
          <Link className={cn(buttonVariants({ variant: events.length === 1 ? 'default' : 'outline' }), 'h-11 rounded-xl px-5 no-underline', events.length === 1 ? 'text-primary-foreground' : 'text-foreground')} href={`/v/${slug}/pay/${e.mine.paymentId}`}>{t('Finish payment')}</Link>
        )}
        {!e.mine && e.open && e.left > 0 && venue.payAtVenue && e.priceCents > 0 && <p className="m-0 text-sm">{t('Sign up at the venue')}</p>}
        {user && !e.mine && e.open && e.left > 0 && !(venue.payAtVenue && e.priceCents > 0) && <SignupForm slug={slug} op="join" id={e.id} label={t('Sign up')} pairs={e.perSignup === 2} primary={events.length === 1} />}
        {!e.open && !e.mine && <p className="m-0 text-sm text-muted-foreground">{t('Sign-ups closed')}</p>}
      </Card>
    );
  };

  return (
    <>
      <h2 className="sr-only">{t('Events and lessons')}</h2>
      {!user && <p className="mt-0 text-sm"><Link href={`/sign-in?back=/v/${slug}/events`}>{t('Sign in to sign up')}</Link></p>}
      {events.length === 0 && <p className="text-muted-foreground">{t('No events scheduled.')}</p>}
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">{events.slice(0, SHOWN).map(card)}</div>
      {events.length > SHOWN && (
        <details>
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center text-sm font-medium group-open:hidden">{t('Show more')}</summary>
          <div className="mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">{events.slice(SHOWN).map(card)}</div>
        </details>
      )}
    </>
  );
}
