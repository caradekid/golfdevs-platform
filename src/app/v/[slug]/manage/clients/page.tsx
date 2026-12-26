import { X } from 'lucide-react';
import Link from 'next/link';
import CloseLink from '@/components/close-link';
import Pending from '@/components/pending';
import More from '@/components/more';
import { clientFile, clientList, whatsapp } from '@/lib/clients';
import { creditOnBooking, packsOnSale } from '@/lib/credit';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { euros, hasEmail } from '@/lib/time';
import { staffContext } from '../context';
import ActionForm from '../form';
import { PageHead, Sheet } from '../ui';
import Tender from '../tender';
import SellPack from '../sell-pack';
import List from './list';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ show?: string; client?: string; import?: string }> };

export default async function Clients({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user, role } = await staffContext(slug);
  const t = await getT();
  const show = query.show === 'owing' || query.show === 'subscribers' ? query.show : undefined;
  const all = await clientList(venue, user.id);
  const packs = await packsOnSale(venue);
  const file = query.client ? await clientFile(venue, user.id, query.client) : null;
  const credits = new Map(await Promise.all((file?.debts ?? []).filter((d) => d.kind === 'booking').map(async (d) => [d.id, await creditOnBooking(venue, d.id)] as const)));

  const when = (date: Date) => date.toLocaleString(INTL[t.locale], { timeZone: venue.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const day = (date: Date) => date.toLocaleDateString(INTL[t.locale], { timeZone: venue.timezone, day: 'numeric', month: 'long' });
  const hours = (minutes: number) => (minutes / 60).toLocaleString(INTL[t.locale]);
  const base = `/v/${slug}/manage/clients`;
  const keep = show ? `show=${show}&` : '';
  const close = show ? `${base}?show=${show}` : base;
  const rows = all
    .filter((c) => (show === 'owing' ? c.owesCents > 0 : show === 'subscribers' ? !!c.plan : true))
    .map((c) => ({ id: c.id, name: c.name, email: hasEmail(c.email) ? c.email : '', phone: c.phone, next: c.next && when(c.next), plan: c.plan, owes: c.owesCents ? euros(c.owesCents, t.locale) : undefined }));
  const filters = [
    { label: t('Everyone'), href: base, on: !show },
    { label: t('Owing money'), href: `${base}?show=owing`, on: show === 'owing' },
    { label: t('Subscribers'), href: `${base}?show=subscribers`, on: show === 'subscribers' },
  ];
  const booking = (b: { id: string; startsAt: Date; simulator: string; noShow: boolean }) => (
    <li key={b.id} className="flex justify-between gap-3"><span className="first-letter:uppercase">{when(b.startsAt)}</span><span className="text-muted-foreground">{b.noShow && <span className="mr-2 text-destructive">{t('no-show')}</span>}{b.simulator}</span></li>
  );

  return (
    <>
      <PageHead title={t('Clients')}>
        {role === 'owner' && <Link className="btn" href={`${base}?${keep}import=1`} scroll={false}>{t('Import clients')}<Pending /></Link>}
      </PageHead>
      <List rows={rows} filters={filters} keep={keep} total={all.length} selected={file?.id} />

      {role === 'owner' && query.import && (
        <Sheet t={t} close={close} title={t('Import clients')}>
          <ActionForm slug={slug} op="importClients" submit={t('Import clients')} className="stack">
            <label>{t('Paste the rows from your spreadsheet: name, email and mobile')}<textarea name="rows" rows={8} required /></label>
            <small>{t('Nobody is emailed. Import only people who are already your clients.')}</small>
          </ActionForm>
        </Sheet>
      )}

      {file && (
        <>
          <CloseLink className="backdrop" href={close} aria-hidden tabIndex={-1} />
          <section className="sheet flex flex-col gap-5" key={file.id} aria-label={file.name}>
            <CloseLink className="close" href={close} escape aria-label={t('Close')}><X aria-hidden className="size-5" /></CloseLink>
            <div className="pr-10">
              <p className="m-0 break-all text-lg font-semibold">{file.name}</p>
              {hasEmail(file.email) && file.email !== file.name && <p className="m-0 break-all text-muted-foreground">{file.email}</p>}
              {file.phone && (
                <p className="m-0 flex flex-wrap items-center gap-x-3 text-muted-foreground">
                  {file.phone}<a href={whatsapp(file.phone)} target="_blank" rel="noreferrer" className="flex min-h-10 items-center">{t('Chat on WhatsApp')}</a>
                </p>
              )}
            </div>

            {/* Collecting what is owed comes first when there is something */}
            <Link className={`btn ${file.debts.length ? '' : 'btn-primary'}`} href={`/v/${slug}/manage?new=any&for=${encodeURIComponent(file.id)}`}>{t('Book for this client')}</Link>

            {file.debts.length > 0 && (
              <div>
                <h2 className="!mt-0 text-destructive">{t('Owes {amount}', { amount: euros(file.debts.reduce((sum, d) => sum + d.cents, 0), t.locale) })}</h2>
                {file.debts.map((d, i) => (
                  <ActionForm key={d.id} slug={slug} op={d.kind === 'fee' ? 'fee' : d.kind === 'event' ? 'signup' : 'paid'} submit={t('Mark as paid at venue')} primary={i === 0} className="item">
                    <input type="hidden" name="id" value={d.id} />
                    <span>{d.kind === 'fee' ? t('Fee for {date}', { date: day(d.at) }) : d.kind === 'event' ? t('Event sign-up') : <span className="first-letter:uppercase">{when(d.at)}</span>}<span className="block text-muted-foreground">{euros(d.cents, t.locale)}</span></span>
                    <Tender t={t} credit={d.kind === 'booking' ? credits.get(d.id) : 0} />
                  </ActionForm>
                ))}
              </div>
            )}

            <div>
              <h2 className="!mt-0">{t('Upcoming bookings')}</h2>
              {file.upcoming.length === 0 ? <p className="hint">{t('None')}</p> : <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">{file.upcoming.map(booking)}</ul>}
              {file.past.some((b) => b.noShow) && <p className="m-0 mt-2 text-sm text-destructive">{t('No-shows: {count}', { count: file.past.filter((b) => b.noShow).length })}</p>}
              {file.past.length > 0 && (
                <More label={t('Past bookings ({count})', { count: file.past.length })}>
                  <ul className="m-0 flex w-full list-none flex-col gap-1 p-0">{file.past.map(booking)}</ul>
                </More>
              )}
            </div>

            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt>{t('Credit')}</dt><dd className="m-0 text-right">{euros(file.creditCents, t.locale)}</dd>
              <dt>{t('Subscription')}</dt>
              <dd className="m-0 text-right">
                {!file.subscription ? t('None') : (
                  <>
                    {file.subscription.plan.name}
                    {file.subscription.plan.includedMinutes > 0 && <span className="block text-muted-foreground">{t('{used} of {total} h used', { used: hours(file.subscription.used), total: hours(file.subscription.plan.includedMinutes) })}</span>}
                    <span className="block text-muted-foreground">{file.subscription.endsAt ? t('ends {date}', { date: day(file.subscription.endsAt) }) : t('renews {date}', { date: day(file.subscription.renews) })}</span>
                  </>
                )}
              </dd>
            </dl>

            <SellPack slug={slug} t={t} packs={packs} customer={file} />

            <ActionForm slug={slug} op="contact" submit={t('Save')} primary={false} className="stack">
              <input type="hidden" name="id" value={file.id} />
              <label>{t('Mobile')}<input key={file.phone} type="tel" name="phone" defaultValue={file.phone} maxLength={20} autoComplete="off" /></label>
              <label>{t('Team note')}<textarea name="note" rows={3} maxLength={1000} defaultValue={file.note} placeholder={t('Only the venue team sees it')} /></label>
            </ActionForm>
          </section>
        </>
      )}
    </>
  );
}
