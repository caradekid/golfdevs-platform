import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import More from '@/components/more';
import { integration } from '@/integrations';
import type { Reason } from '@/integrations/types';
import { getT } from '@/lib/i18n/server';
import { connectionOf, type Kind, VAT_RATES } from '@/lib/integrations';
import { sendAll } from '@/lib/send-sales';
import { euros } from '@/lib/time';
import { staffContext } from '../../context';
import ActionForm from '../../form';

export default async function Integration({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { venue, user, role } = await staffContext(slug);
  const tool = integration(id);
  if (!tool || role !== 'owner') notFound();
  const t = await getT();
  // Anything collected elsewhere and not sent yet goes now
  await sendAll(venue);
  const link = await connectionOf(venue, user.id, id);
  const name = tool.name;
  const date = (d: Date) => d.toLocaleDateString(t.locale, { day: 'numeric', month: 'short', timeZone: venue.timezone });
  const WHAT: Record<Kind, string> = { booking: t('Booking'), fee: t('Subscription fee'), pack: t('Pack'), event: t('Event'), extra: t('Extra') };
  const WHY: Record<Reason, string> = {
    key: t('Not sent: {name} no longer accepts the key', { name }),
    refused: t('Not sent: {name} rejected it', { name }),
    limit: t('Not sent: your {name} plan limit is reached', { name }),
    no_answer: t('No answer from {name}: check there before sending again', { name }),
  };
  const form = (
    <ActionForm slug={slug} op="connectIntegration" submit={t('Connect {name}', { name })} className="stack">
      <input type="hidden" name="id" value={id} />
      <label>{t('{name} API key', { name })}<input type="password" name="key" required autoComplete="off" /></label>
      <a href={tool.keyHelp} target="_blank" rel="noreferrer" className="text-sm">{t('Where to find the key')}</a>
      <label>{t('VAT included in your prices')}
        <select name="vat" defaultValue={link?.vatPercent ?? VAT_RATES[0]}>{VAT_RATES.map((v) => <option key={v} value={v}>{v}%</option>)}</select>
      </label>
    </ActionForm>
  );
  return (
    <div className="column">
      <Link href={`/v/${slug}/manage/integrations`} className="inline-flex items-center gap-1 text-sm text-muted-foreground no-underline">
        <ChevronLeft aria-hidden className="size-4" />{t('Integrations')}
      </Link>
      <div className="mb-4 mt-2 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={tool.logo} alt="" width={40} height={40} className="size-10 rounded-lg" />
        <h1 className="m-0">{name}</h1>
      </div>
      {!link ? (
        <>
          <p>{t('Every sale you collect from now on is sent to {name}.', { name })}</p>
          {form}
        </>
      ) : (
        <>
          <p>{t('Connected since {date}. New sales are sent on their own.', { date: date(link.connectedAt) })}</p>
          <h2 className="mb-0 text-sm font-semibold text-muted-foreground">{t('Latest sales')}</h2>
          {!link.lines.length && <p className="text-muted-foreground">{t('Nothing sent yet.')}</p>}
          <ul className="m-0 list-none p-0">
            {link.lines.map((l) => (
              <li key={l.paymentId} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3">
                <span className="w-14 text-sm text-muted-foreground">{date(l.day)}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{l.extra ?? WHAT[l.kind]}{l.name && `, ${l.name}`}</span>
                  <span className={`text-sm ${l.state === 'failed' || l.refunded ? 'text-destructive' : 'text-muted-foreground'}`}>
                    {l.state === 'failed' ? WHY[l.reason!] : l.refunded ? t('Refunded since: correct it in {name}', { name }) : l.state === 'sent' ? t('Sent') : t('Sending…')}
                  </span>
                </span>
                <span>{euros(l.cents, t.locale)}</span>
                {l.state === 'failed' && (
                  <ActionForm slug={slug} op="retrySale" submit={t('Send again')} primary={false}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="paymentId" value={l.paymentId} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          <More label={t('Change the key or VAT')}>{form}</More>
          <ActionForm slug={slug} op="disconnectIntegration" submit={t('Disconnect {name}', { name })} danger className="row mt-6">
            <input type="hidden" name="id" value={id} />
          </ActionForm>
        </>
      )}
    </div>
  );
}
