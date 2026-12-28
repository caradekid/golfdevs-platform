import Link from 'next/link';
import More from '@/components/more';
import Shell from '@/components/shell';
import { getT } from '@/lib/i18n/server';
import { dayLabel, euros } from '@/lib/time';
import { currentUser, venueBySlug } from '@/lib/venue';
import { withdrawable } from '@/lib/withdrawal';
import Confirm from './button';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ done?: string }> };

export const generateMetadata = async () => ({ title: (await getT())('Withdraw from contract') });

export default async function Withdraw({ params, searchParams }: Props) {
  const { slug } = await params;
  const { done } = await searchParams;
  const venue = await venueBySlug(slug);
  const t = await getT();
  const user = await currentUser();
  const purchases = user ? await withdrawable(venue, user.id) : [];

  return (
    <Shell back={{ href: `/v/${slug}`, label: venue.name }} title={t('Withdraw from contract')}>
      {done && <p className="m-0 mb-4 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground" role="status">{t('Done. We’ve emailed you the confirmation.')}</p>}
      <p className="m-0 mb-4 text-sm text-muted-foreground">{t('You have 14 days to withdraw from a subscription, pack or gift card bought online. You get back what you have not used.')}</p>
      {!user ? <p className="text-sm"><Link href={`/sign-in?back=/v/${slug}/withdraw`}>{t('Sign in to see your purchases')}</Link></p>
        : purchases.length === 0 ? <p className="text-sm">{t('You have no purchases you can withdraw from.')}</p>
        : purchases.map((p) => (
          <article key={p.paymentId} className="mb-3 rounded-2xl border px-4">
            <div className="py-4 leading-snug">
              <strong className="block">{p.kind === 'gift' ? t('Gift card') : p.name}</strong>
              <span className="block text-sm text-muted-foreground">{t('{amount}, until {date}', { amount: euros(p.paidCents, t.locale), date: dayLabel(p.until, { day: 'numeric', month: 'long' }, t.locale) })}</span>
            </div>
            <More label={t('Withdraw from contract here')}>
              <p className="m-0">{t('You’ll get back {amount}. We’ll send the confirmation to {email}.', { amount: euros(p.refundCents, t.locale), email: user.email })}</p>
              <Confirm slug={slug} id={p.paymentId} label={t('Confirm withdrawal')} />
            </More>
          </article>
        ))}
    </Shell>
  );
}
