import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import More from '@/components/more';
import { stripeStatus } from '@/lib/connect';
import { stripeKey } from '@/lib/env';
import { getT } from '@/lib/i18n/server';
import { staffContext } from '../../context';
import ActionForm from '../../form';

export default async function Stripe({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, user, role } = await staffContext(slug);
  if (role !== 'owner' || !stripeKey()) notFound();
  const t = await getT();
  const state = await stripeStatus(venue, user.id);
  return (
    <div className="column">
      <Link href={`/v/${slug}/manage/integrations`} className="mb-3 inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground no-underline">
        <ChevronLeft aria-hidden className="size-4" />{t('Integrations')}
      </Link>
      <h1 className="mt-0">Stripe</h1>
      <article className="panel">
        {state === 'ready' ? (
          <>
            <p className="m-0">{t('Connected: online payments go to your Stripe account.')}</p>
            {venue.payAtVenue && <p className="mb-0 mt-3 text-sm">{t('To charge online, set “How players pay” to “Online” in Settings.')}</p>}
          </>
        ) : (
          <ActionForm slug={slug} op="stripe" submit={state === 'none' ? t('Connect Stripe') : t('Finish in Stripe')}>
            <p className="m-0 mb-3">{state === 'none' ? t('Get online payments into your own Stripe account.') : t('Stripe still needs some details before it can take cards.')}</p>
          </ActionForm>
        )}
      </article>
      {state !== 'none' && (
        <More label={t('Disconnect Stripe')}>
          <p className="m-0">{t('This account stops receiving payments. Connecting again creates a new one.')}</p>
          <ActionForm slug={slug} op="disconnectStripe" submit={t('Disconnect Stripe')} danger />
        </More>
      )}
    </div>
  );
}
