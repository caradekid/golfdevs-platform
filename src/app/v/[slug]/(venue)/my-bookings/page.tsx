import Link from 'next/link';
import { redirect } from 'next/navigation';
import { canCancel, myBookings } from '@/lib/bookings';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { dayIn, euros } from '@/lib/time';
import { cn } from '@/lib/utils';
import { currentUser, venueBySlug } from '@/lib/venue';
import Card from '@/components/card';
import { buttonVariants } from '@/components/ui/button';
import CancelButton from './cancel-button';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ done?: string; cancelled?: string; refunded?: string; credit?: string }> };

export default async function MyBookings({ params, searchParams }: Props) {
  const { slug } = await params;
  const { done, cancelled, refunded, credit } = await searchParams;
  const t = await getT();
  // Whole sentences, one after another
  const back = [
    Number(refunded) > 0 && t('You’ll be refunded {amount}.', { amount: euros(Number(refunded), t.locale) }),
    Number(credit) > 0 && t('{amount} goes back to your credit.', { amount: euros(Number(credit), t.locale) }),
  ].filter(Boolean).join(' ');
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) redirect(`/sign-in?back=/v/${slug}/my-bookings`);
  const list = await myBookings(venue, user.id);

  const format = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleString(INTL[t.locale], { ...options, timeZone: venue.timezone });
  const time = { hour: '2-digit', minute: '2-digit' } as const;

  // One filled button: the first booking still to be paid
  const first = list.find((b) => b.paymentStatus === 'pending' && b.method !== 'venue')?.id;
  const main = cn(buttonVariants(), 'h-11 rounded-xl px-5 text-primary-foreground no-underline');

  return (
    <>
      <h2 className="m-0 mb-4 text-lg">{t('My bookings')}</h2>
      {(done || cancelled) && (
        <p className="m-0 mb-4 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">{done ? t('Booking confirmed.') : t('Booking cancelled.')} {back}</p>
      )}
      {list.length === 0 && (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-muted-foreground">{t('You have no upcoming bookings.')}</p>
          <Link className={main} href={`/v/${slug}`}>{t('Book')}</Link>
        </div>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((b) => (
        <Card
          key={b.id}
          header={<>
            <strong className="block">{format(b.startsAt, { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
            <span className="block text-sm text-muted-foreground">{format(b.startsAt, time)}–{format(b.endsAt, time)}</span>
            <span className="block text-sm text-muted-foreground">{b.resourceName}</span>
          </>}
          details={<>
            <p className="m-0 text-muted-foreground">
              {b.players === 1 ? t('1 player') : t('{count} players', { count: b.players })}, {euros(b.priceCents + b.items.reduce((sum, i) => sum + i.priceCents, 0), t.locale)}
              {b.items.length > 0 && <span className="block">{t('Extras: {list}', { list: b.items.map((i) => `${i.name} (${euros(i.priceCents, t.locale)})`).join(', ') })}</span>}
            </p>
            {b.status === 'pending' ? (
              <CancelButton slug={slug} id={b.id} />
            ) : canCancel(venue, b.startsAt) ? (
              <div className="flex flex-wrap items-center gap-2">
                <Link className={cn(buttonVariants({ variant: 'outline' }), 'h-10 rounded-lg px-4 text-foreground no-underline')} href={`/v/${slug}?day=${dayIn(b.startsAt, venue.timezone)}&move=${b.id}`}>{t('Change booking')}</Link>
                <CancelButton slug={slug} id={b.id} />
              </div>
            ) : (
              <p className="m-0">{t('Too late to cancel or change (deadline: {hours} h before).', { hours: venue.cancelNoticeHours })}</p>
            )}
          </>}
        >
          {b.paymentStatus === 'pending' && b.method === 'venue' && b.priceCents + b.items.length > 0 && (
            <p className="m-0 text-sm">{t('{amount} to pay at the venue', { amount: euros(b.priceCents + b.items.reduce((sum, i) => sum + i.priceCents, 0), t.locale) })}</p>
          )}
          {b.paymentStatus === 'pending' && b.method !== 'venue' && (
            <>
              <p className="m-0 text-sm text-destructive">
                {b.status === 'pending' && b.holdExpiresAt ? t('Payment due: slot held until {time}', { time: format(b.holdExpiresAt, time) }) : t('Unpaid')}
              </p>
              <Link className={b.id === first ? main : cn(buttonVariants({ variant: 'outline' }), 'h-11 rounded-xl px-5 text-foreground no-underline')} href={`/v/${slug}/pay/${b.paymentId}`}>{t('Pay now')}</Link>
            </>
          )}
        </Card>
      ))}
      </div>
    </>
  );
}
