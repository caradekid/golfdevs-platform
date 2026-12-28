import Link from 'next/link';
import Card from '@/components/card';
import More from '@/components/more';
import { GIFT_MAX, GIFT_MIN, giftsBought, packsOnSale, wallet } from '@/lib/credit';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { euros } from '@/lib/time';
import { currentUser, publicResources, venueBySlug } from '@/lib/venue';
import Form from './form';
import { paysAtVenue } from '@/lib/env';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ redeemed?: string }> };

export default async function Credit({ params, searchParams }: Props) {
  const { slug } = await params;
  const { redeemed } = await searchParams;
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();
  const packs = await packsOnSale(venue);
  const sims = await publicResources(venue);
  const mine = user ? await wallet(venue, user.id) : [];
  const gifts = user ? await giftsBought(venue, user.id) : [];
  const where = (ids: string[] | null) => (ids ? sims.filter((s) => ids.includes(s.id)).map((s) => s.name).join(', ') : t('All simulators'));
  const day = (date: Date) => date.toLocaleDateString(INTL[t.locale], { timeZone: venue.timezone });

  const balance = mine.reduce((sum, c) => sum + c.balance, 0);

  return (
    <>
      <h2 className="sr-only">{t('Packs and gifts')}</h2>
      {Number(redeemed) > 0 && <p className="m-0 mb-3 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">{t('Redeemed: {amount} of credit.', { amount: euros(Number(redeemed), t.locale) })}</p>}
      {!user && <p className="mt-0 text-sm"><Link href={`/sign-in?back=/v/${slug}/credit`}>{t('Sign in to buy, redeem or see your credit')}</Link></p>}

      {/* Credit only shows when there is some */}
      {balance > 0 && (
        <article className="mb-4 rounded-2xl border px-4">
          <div className="py-4 leading-snug">
            <span className="block text-2xl font-semibold">{euros(balance, t.locale)}</span>
            <span className="text-sm text-muted-foreground">{t('Your credit')}</span>
            {paysAtVenue(venue) && <span className="block text-sm">{t('It is used when you pay at the venue.')}</span>}
          </div>
          <More label={t('Where it’s from and when it expires')}>
            {mine.map((c) => (
              <p key={c.id} className="m-0"><strong>{euros(c.balance, t.locale)}</strong> {c.kind === 'gift' ? t('Gift card') : c.name}<span className="block text-muted-foreground">{where(c.resourceIds)}</span><span className="block text-muted-foreground">{t('expires {date}', { date: day(c.expiresAt!) })}</span></p>
            ))}
          </More>
        </article>
      )}

      {paysAtVenue(venue) && packs.length > 0 && <p className="mt-0 text-sm">{t('Buy packs at the venue.')}</p>}
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {packs.map((p) => (
        <Card
          key={p.id}
          header={<>
            <strong className="block">{p.name}</strong>
            <span className="block text-sm">{t('Pay {price}, get {credit}', { price: euros(p.priceCents, t.locale), credit: euros(p.creditCents, t.locale) })}</span>
          </>}
          details={<>
            <p className="m-0">{where(p.resourceIds)}</p>
            <p className="m-0">{t('valid for {days} days', { days: p.validDays })}</p>
          </>}
        >
          {user && !paysAtVenue(venue) && <Form slug={slug} op="pack" submit={t('Buy pack')} primary={packs.length === 1}><input type="hidden" name="id" value={p.id} /></Form>}
        </Card>
      ))}

      </div>
      {user && (
        <div className="mt-6 border-b">
          {!paysAtVenue(venue) && (
            <More label={t('Gift credit')}>
              <Form slug={slug} op="gift" submit={t('Buy gift card')}>
                <label>{t('Amount (€)')} <input type="number" name="euros" min={GIFT_MIN / 100} max={GIFT_MAX / 100} defaultValue={50} required className="h-11 w-24" /></label>
              </Form>
              {gifts.map((g) => (
                <p key={g.id} className="m-0">
                  <strong className="mr-3">{g.code}</strong>{euros(g.valueCents, t.locale)}<br />
                  <span className="text-muted-foreground">{g.ownerId ? t('Redeemed') : t('Not redeemed, expires {date}', { date: day(g.expiresAt!) })}</span>
                </p>
              ))}
            </More>
          )}
          <More label={t('Redeem a gift card')}>
            <Form slug={slug} op="redeem" submit={t('Redeem gift card')}>
              <input name="code" placeholder={t('Code')} required aria-label={t('Gift card code')} className="h-11" />
            </Form>
          </More>
        </div>
      )}
    </>
  );
}
