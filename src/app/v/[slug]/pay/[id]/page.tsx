import Shell from '@/components/shell';
import Link from 'next/link';
import { headers } from 'next/headers';
import { returnFromStripe, syncRefunds } from '@/lib/checkout';
import { liveMode, onlinePayments, stripeKey } from '@/lib/env';
import { notFound } from 'next/navigation';
import More from '@/components/more';
import { Button } from '@/components/ui/button';
import { BookingError } from '@/lib/bookings';
import { when } from '@/lib/notify';
import { eventWhen } from '@/lib/event-text';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { paymentDetail } from '@/lib/payments';
import { allowCode, TOO_MANY_CODES } from '@/lib/throttle';
import { euros } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';
import AutoCheck from './auto-check';
import PayButtons from './buttons';

type Props = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ session?: string; code?: string; credit?: string; extra?: string | string[] }> };

/** No sign-in needed: anyone with the link can pay. Shows no personal data. */
export default async function Pay({ params, searchParams }: Props) {
  const { slug, id } = await params;
  const { code, credit: withCredit, extra, session } = await searchParams;
  const addons = [extra ?? []].flat();
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) notFound();
  const useCredit = withCredit === '1';
  // Back from Stripe: ask Stripe whether it was really paid
  // If Stripe doesn’t answer, show the page anyway; its webhook will confirm
  const back = session && stripeKey() ? await returnFromStripe(venue, id, session) : undefined;
  if (back?.result === 'refunded') await syncRefunds(venue);
  const tryCode = !code || (await allowCode(await headers()));
  const found = await paymentDetail(venue, id, new Date(), { code: tryCode ? code : undefined, useCredit, userId: user?.id, addons }).catch((error) => {
    if (error instanceof BookingError) notFound();
    throw error;
  });
  const { payment, booking, credit, plan: feePlan, event, signup, items, simName, quote } = found;
  const extras = items.reduce((sum, i) => sum + i.priceCents, 0);
  const due = quote ? quote.due : payment.amountCents;
  const pending = payment.status === 'pending';
  const hold = (date: Date | null | undefined) => date?.toLocaleTimeString(INTL[t.locale], { timeZone: venue.timezone, hour: '2-digit', minute: '2-digit' });
  // The breakdown only shows when the total isn’t simply the price
  const lines: [string, string][] = !quote ? [] : [
    ...(quote.member ? [[t(quote.member.minutes > 0 ? '{name} subscription ({minutes} min included)' : '{name} subscription', { name: quote.member.name, minutes: quote.member.minutes }), `−${euros(quote.member.off, t.locale)}`] as [string, string]] : []),
    ...(quote.member?.guests ? [[t('Includes guests'), euros(quote.member.guests, t.locale)] as [string, string]] : []),
    ...(quote.discount ? [[t('Code {code}', { code: quote.discount.code }), `−${euros(quote.discount.off, t.locale)}`] as [string, string]] : []),
    ...(quote.fromCredit > 0 ? [[t('Your credit'), `−${euros(quote.fromCredit, t.locale)}`] as [string, string]] : []),
    ...quote.items.map((i) => [i.name, `+${euros(i.priceCents, t.locale)}`] as [string, string]),
  ];
  const row = 'm-0 flex justify-between gap-4';

  return (
    <Shell back={{ href: `/v/${slug}`, label: venue.name }} title={pending ? t('Confirm and pay') : payment.status === 'paid' ? t('Receipt') : t('Payment unavailable')}>

      {payment.status === 'paid' && (
        <p className="m-0 mb-4 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">
          {booking ? t('Paid. Your booking is confirmed.') : event ? t('Paid. You’re in.') : feePlan ? t('Paid. You’re now subscribed.')
            : credit?.kind === 'gift' ? (user?.id === credit.buyerId ? <>{t('Paid. Gift code:')} <strong>{credit.code}</strong></> : t('Paid. The gift code is in the buyer’s email.')) : t('Paid. Your credit is ready.')}
        </p>
      )}
      {back?.result === 'refunded' && back.paymentId === id && (
        <p className="m-0 mb-4 text-sm" role="alert">{t('We couldn’t confirm it, so we’ve refunded you. Check the total and try again.')}</p>
      )}
      {payment.status === 'refunded' && <p className="text-sm">{t('Cancelled: refunded {amount}.', { amount: euros(payment.refundedCents, t.locale) })}</p>}
      {payment.status === 'void' && <p className="text-sm">{t('The time to pay has passed or the booking was cancelled. Nothing has been charged.')}</p>}

      <article className="rounded-2xl border px-4">
        <div className="py-4 leading-snug">
          {booking ? (
            <>
              <strong className="block">{when(venue, booking.startsAt, t.locale)}</strong>
              <span className="text-sm text-muted-foreground">{simName}, {booking.players === 1 ? t('1 player') : t('{count} players', { count: booking.players })}</span>
            </>
          ) : credit ? (
            <>
              <strong className="block">{credit.kind === 'gift' ? t('Gift card') : credit.name}</strong>
              <span className="text-sm text-muted-foreground">{t('{amount} of credit, expires after {days} days', { amount: euros(credit.valueCents, t.locale), days: credit.validDays })}</span>
            </>
          ) : event ? (
            <>
              <strong className="block">{event.name}</strong>
              <span className="text-sm text-muted-foreground">{eventWhen(event, t)}{signup?.partnerName && signup.userId === user?.id && <span className="block">{t('with {name}', { name: signup.partnerName })}</span>}</span>
            </>
          ) : (
            <>
              <strong className="block">{feePlan!.name}</strong>
              <span className="text-sm text-muted-foreground">{stripeKey() ? t('Paid now, then charged to your card every month until you cancel.') : t('Monthly fee. The first one is paid now.')}</span>
            </>
          )}
        </div>

        <div className="border-t py-3 text-sm">
          {lines.length > 0 && (
            <div className="mb-2 flex flex-col gap-1 text-muted-foreground">
              <p className={row}><span>{t('Price')}</span><span>{euros(quote!.gross, t.locale)}</span></p>
              {lines.map(([label, value]) => <p key={label} className={row}><span>{label}</span><span>{value}</span></p>)}
            </div>
          )}
          <p className={`${row} text-lg font-semibold`}><span>{t('Total')}</span><span>{euros(due, t.locale)}</span></p>
        </div>

        {pending && quote && (
          <form method="get">
            {quote.available > 0 && (
              <div className="border-t py-2 text-sm"><AutoCheck name="credit" value="1" label={t('Use my credit ({amount})', { amount: euros(quote.available, t.locale) })} checked={useCredit} /></div>
            )}
            {quote.offered.length > 0 && (
              <More label={t('Add extras')} open={addons.length > 0}>
                {quote.offered.map((a) => <AutoCheck key={a.id} name="extra" value={a.id} label={`${a.name} (+${euros(a.priceCents, t.locale)})`} checked={addons.includes(a.id)} />)}
              </More>
            )}
            <More label={t('Got a code?')} open={!!code}>
              <div className="flex w-full gap-2">
                <input name="code" placeholder={t('Discount code')} defaultValue={code} aria-label={t('Discount code')} className="h-10 min-w-0 flex-1" />
                <Button type="submit" variant="outline" className="h-10 rounded-lg px-4">{t('Apply code')}</Button>
              </div>
              {(quote.codeError || !tryCode) && <span className="text-destructive" role="alert">{t(quote.codeError ?? TOO_MANY_CODES)}</span>}
            </More>
          </form>
        )}
        {!pending && items.length > 0 && <p className="m-0 border-t py-3 text-sm text-muted-foreground">{t('Extras: {list}', { list: items.map((i) => i.name).join(', ') })}</p>}
        {!pending && booking && (booking.discountCents > 0 || booking.priceCents + extras > payment.amountCents) && (
          <p className="m-0 border-t py-3 text-sm text-muted-foreground">
            {booking.discountCents > 0 && `${t('Discount of {amount}.', { amount: euros(booking.discountCents, t.locale) })} `}
            {booking.priceCents + extras > payment.amountCents && t('{amount} paid with credit.', { amount: euros(booking.priceCents + extras - payment.amountCents, t.locale) })}
          </p>
        )}
        {pending && (booking || signup) && (
          <More label={t('Cancellation')}>
            <p className="m-0">{t('Full refund if you cancel up to {hours} h before.', { hours: venue.cancelNoticeHours })}</p>
          </More>
        )}
      </article>

      {pending && (
        <div className="mt-4">
          {(booking?.status === 'pending' || signup) && (
            <p className="m-0 mb-2 text-center text-sm text-muted-foreground">
              {signup ? t('We’re holding your place until {time}', { time: hold(signup.holdExpiresAt)! }) : t('We’re holding your slot until {time}', { time: hold(booking?.holdExpiresAt)! })}
            </p>
          )}
          {onlinePayments(venue) ? (
            <PayButtons
              key={`${due}-${quote?.discount?.code}-${useCredit}-${addons.join()}`} slug={slug} id={id}
              label={due === 0 ? t('Confirm at no cost') : t('Pay {amount}', { amount: euros(due, t.locale) })}
              stripe={!!stripeKey()} test={!liveMode()} code={quote?.discount?.code} useCredit={useCredit} addons={quote?.items.map((a) => a.id)} expected={quote?.due}
            />
          ) : <p className="text-sm">{t('Payments here are made at the venue')}</p>}
        </div>
      )}
      <p className="mt-6 text-center text-sm">
        {booking ? <Link href={`/v/${slug}/my-bookings`}>{t('My bookings')}</Link>
          : event ? <Link href={`/v/${slug}/events`}>{t('Events')}</Link>
          : credit ? <Link href={`/v/${slug}/credit`}>{t('Packs and gifts')}</Link> : <Link href={`/v/${slug}/members`}>{t('My subscription')}</Link>}
      </p>
    </Shell>
  );
}
