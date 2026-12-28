import Link from 'next/link';
import Card from '@/components/card';
import More from '@/components/more';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { myMembership, plansFor } from '@/lib/membership';
import { planText } from '@/lib/plan-text';
import { euros } from '@/lib/time';
import { currentUser, publicResources, venueBySlug } from '@/lib/venue';
import Button from './button';
import { finishCardChange } from '@/lib/card';
import { paysAtVenue, stripeKey } from '@/lib/env';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ plan?: string; card?: string }> };

export default async function Members({ params, searchParams }: Props) {
  const { slug } = await params;
  const { plan, card } = await searchParams;
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();
  // Back from typing a new card. If Stripe doesn’t answer, its webhook will apply it
  const changed = !!user && !!card && !!stripeKey() && await myMembership(venue, user.id)
    .then((m) => m && finishCardChange(venue, card, { userId: user.id, account: m.stripeAccount }))
    .catch((error) => { console.error('stripe', error); return false; });
  const sims = await publicResources(venue);
  const mine = user ? await myMembership(venue, user.id) : null;
  const plans = mine ? [] : await plansFor(venue, plan);
  const day = (date: Date) => date.toLocaleDateString(INTL[t.locale], { timeZone: venue.timezone, day: 'numeric', month: 'long', year: 'numeric' });
  const benefits = (p: Parameters<typeof planText>[0]) => <ul className="m-0 pl-5">{planText(p, sims, t).map((term) => <li key={term}>{term}</li>)}</ul>;

  const unpaid = mine?.fees.filter((f) => f.status !== 'paid') ?? [];

  // Paid is the normal state, so only what is owed gets a word
  const fee = (f: (typeof unpaid)[number]) => (
    <p key={f.id} className="m-0 flex w-full flex-wrap justify-between gap-x-3">
      <span>{day(f.periodStart!)}</span>
      {f.status !== 'paid' && <span className="text-destructive">{t('to be paid at the venue')}</span>}
      <span className="ml-auto tabular-nums">{euros(f.amountCents, t.locale)}</span>
    </p>
  );

  return (
    <>
      <h2 className="sr-only">{mine ? t('Your subscription') : t('Subscribe')}</h2>
      {!user && <p className="mt-0 text-sm"><Link href={`/sign-in?back=/v/${slug}/members${plan ? `?plan=${plan}` : ''}`}>{t('Sign in to subscribe or see your fee')}</Link></p>}

      {changed && <p className="mt-0 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">{t('Done. Your next fees will be charged to the new card.')}</p>}

      {mine && (
        <article className="rounded-2xl border px-4">
          <div className="flex flex-col items-start gap-3 py-4 leading-snug">
            <p className="m-0">
              <strong className="block">{mine.plan.name}</strong>
              <span className="block text-sm text-muted-foreground">
                {mine.endsAt ? t('Ends {date}', { date: day(mine.endsAt) }) : t('{price} a month, renews {date}', { price: euros(mine.plan.priceCents, t.locale), date: day(mine.renews) })}
              </span>
            </p>
            {mine.plan.includedMinutes > 0 && (
              <div className="w-full text-sm">
                <p className="m-0 mb-1">{t('{used} of {total} h used this month', { used: (mine.used / 60).toLocaleString(INTL[t.locale]), total: (mine.plan.includedMinutes / 60).toLocaleString(INTL[t.locale]) })}</p>
                <div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, (mine.used / mine.plan.includedMinutes) * 100)}%` }} /></div>
              </div>
            )}
            {unpaid.length > 0 && <p className="m-0 text-sm text-destructive">{t('You have a fee to pay at the venue.')}</p>}
            {mine.endsAt && <Button slug={slug} op="stay" id="" label={t('Keep subscription')} />}
          </div>
          <More label={t('Benefits')}>{benefits(mine.plan)}</More>
          <More label={t('Fees')}>
            {mine.fees.slice(0, 6).map(fee)}
            {mine.fees.length > 6 && (
              <details className="w-full">
                <summary className="min-h-10 cursor-pointer list-none font-medium">{t('Show more')}</summary>
                <div className="flex flex-col gap-3">{mine.fees.slice(6).map(fee)}</div>
              </details>
            )}
          </More>
          {!mine.endsAt && mine.stripeSubscription && stripeKey() && (
            <More label={t('Payment card')}>
              <Button slug={slug} op="card" id="" label={t('Change card')} primary={false} />
            </More>
          )}
          {!mine.endsAt && (
            <More label={t('Cancel subscription')}>
              <p className="m-0 text-muted-foreground">{t('Your subscription lasts until the end of the paid month.')}</p>
              <Button slug={slug} op="leave" id="" label={t('Yes, cancel')} primary={false} />
            </More>
          )}
        </article>
      )}

      {!mine && plans.length === 0 && <p className="text-muted-foreground">{t('No plans on sale right now.')}</p>}
      {paysAtVenue(venue) && plans.length > 0 && <p className="mt-0 text-sm">{t('Subscribe at the venue.')}</p>}
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {plans.map((p) => {
        const terms = planText(p, sims, t);
        const restricted = p.weekdays || p.fromMin > 0 || p.toMin < 1440;
        return (
          <Card
            key={p.id}
            header={<>
              <strong className="block">{p.name}</strong>
              <span className="block text-xl font-semibold">{euros(p.priceCents, t.locale)} <span className="text-sm font-normal text-muted-foreground">{t('a month')}</span></span>
              <span className="block text-sm">{terms[0]}</span>
              {/* A day or time restriction is never collapsed: it changes what you buy */}
              {restricted && terms.length > 1 && <span className="block text-sm font-medium">{terms.at(-1)}</span>}
            </>}
            details={terms.length > 1 ? benefits(p) : undefined}
          >
            {user && !paysAtVenue(venue) && <Button slug={slug} op="join" id={p.id} label={t('Subscribe me')} primary={plans.length === 1} />}
          </Card>
        );
      })}
      </div>
    </>
  );
}
