import { integrationLink } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { integrations } from '@/integrations';
import { stripeKey } from '@/lib/env';
import { getT } from '@/lib/i18n/server';
import { staffContext } from '../context';
import Row from './row';
import { PageHead } from '../ui';

export default async function Integrations({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, role } = await staffContext(slug);
  const t = await getT();
  const base = `/v/${slug}/manage`;
  const owner = role === 'owner';
  const connected = owner ? (await withVenue(venue.id, (tx) => tx.select({ id: integrationLink.provider }).from(integrationLink))).map((l) => l.id) : [];
  const section = 'mt-8 first-of-type:mt-4';
  const title = 'm-0 text-sm font-semibold text-muted-foreground';
  return (
    <div className="column">
      <PageHead title={t('Integrations')} />
      {owner && (
        <section className={section}>
          <h2 className={title}>{t('Billing')}</h2>
          {integrations.map((i) => (
            <Row key={i.id} href={`${base}/integrations/${i.id}`} logo={i.logo} name={i.name}
              text={t('Gets a document for every sale you collect')} state={connected.includes(i.id) ? t('Connected') : undefined} />
          ))}
        </section>
      )}
      {owner && stripeKey() && (
        <section className={section}>
          <h2 className={title}>{t('Payments')}</h2>
          <Row href={`${base}/settings`} logo="/integrations/stripe.png" name="Stripe"
            text={t('Charges online, into your account')} state={venue.stripeReady ? t('Connected') : undefined} />
        </section>
      )}
      <section className={section}>
        <h2 className={title}>{t('Assistant')}</h2>
        <Row href={`${base}/assistant`} logo="/integrations/claude.png" name={t('Claude and other assistants')} text={t('Check and book by asking it')} />
      </section>
    </div>
  );
}
