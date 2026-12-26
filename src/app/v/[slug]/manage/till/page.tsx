import { ChevronRight, X } from 'lucide-react';
import Link from 'next/link';
import CloseLink from '@/components/close-link';
import More from '@/components/more';
import Pending from '@/components/pending';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { creditOnBooking, packsOnSale } from '@/lib/credit';
import { dayTill, type How, type Line } from '@/lib/till';
import { addDays, dayIn, dayLabel, euros, person } from '@/lib/time';
import { staffContext } from '../context';
import { PageHead, Panel, Sheet, Stat, Stepper } from '../ui';
import ActionForm from '../form';
import SellPack from '../sell-pack';
import Tender from '../tender';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ day?: string; payment?: string; sell?: string }> };

const columns = 'grid grid-cols-[3.5rem_minmax(0,1fr)_auto_1rem] items-center gap-x-4 px-2 md:grid-cols-[3.5rem_minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,0.6fr)_5rem_1rem]';

export default async function Till({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user } = await staffContext(slug);
  const t = await getT();
  const today = dayIn(new Date(), venue.timezone);
  const day = query.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day) && !Number.isNaN(Date.parse(query.day)) ? query.day : today;
  const { due, paid, earlierCents } = await dayTill(venue, user.id, day);

  const packs = await packsOnSale(venue);
  const base = `/v/${slug}/manage/till?day=${day}`;
  const selected = [...due, ...paid].find((l) => l.id === query.payment);
  const credit = selected && !selected.how && selected.kind === 'booking' ? await creditOnBooking(venue, selected.bookingId!) : 0;
  const time = (date: Date) => date.toLocaleTimeString(INTL[t.locale], { timeZone: venue.timezone, hour: '2-digit', minute: '2-digit' });
  const total = (lines: Line[]) => lines.reduce((sum, l) => sum + l.cents, 0);
  const name = (l: Line) => (person(l.email) === 'deleted account' ? t('deleted account') : l.name);
  const what = (l: Line) => (l.kind === 'fee' ? t('Subscription fee') : l.kind === 'pack' ? t('Pack') : l.kind === 'event' ? t('Event sign-up') : l.kind === 'extra' ? t('Extra, {name}', { name: l.extra! })
    : l.simulator ? t('Booking, {simulator}', { simulator: l.simulator }) : t('Booking'));
  const ways: Record<How, string> = { cash: t('Cash'), card: t('Card'), venue: t('Not recorded'), online: t('Online') };
  const split = (Object.keys(ways) as How[]).map((how) => ({ label: ways[how], cents: total(paid.filter((l) => l.how === how)) })).filter((s) => s.cents > 0);

  const row = (l: Line) => (
    <Link key={l.id} href={`${base}&payment=${l.id}`} scroll={false} className={`${columns} -mx-2 min-h-13 border-b py-2 text-sm text-foreground no-underline last:border-b-0 ${l.id === selected?.id ? 'bg-accent' : 'hover:bg-muted'}`}>
      <span>{time(l.at)}</span>
      <span className="min-w-0"><strong className="block truncate">{name(l)}</strong><span className="block truncate text-muted-foreground md:hidden">{what(l)}</span></span>
      <span className="hidden md:block">{what(l)}</span>
      <span className="hidden text-muted-foreground md:block">{l.how && (l.refunded ? t('Refunded') : ways[l.how])}</span>
      <span className="text-right font-semibold tabular-nums">{euros(l.cents, t.locale)}</span>
      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
    </Link>
  );

  return (
    <>
      <PageHead title={t('Till')}>
        <Stepper
          t={t} label={dayLabel(day, { weekday: 'short', day: 'numeric', month: 'long' }, t.locale)}
          prev={{ href: `/v/${slug}/manage/till?day=${addDays(day, -1)}`, label: t('Previous day') }}
          next={{ href: `/v/${slug}/manage/till?day=${addDays(day, 1)}`, label: t('Next day') }}
          today={day !== today ? `/v/${slug}/manage/till` : undefined}
        />
        {packs.length > 0 && <Link className="btn btn-primary" href={`${base}&sell=1`} scroll={false}>{t('Sell pack')}<Pending /></Link>}
      </PageHead>

      <div className="stats">
        <Stat label={t('Collected')} value={euros(total(paid), t.locale)} note={split.length > 0 && split.map((s) => <span key={s.label} className="block">{s.label} {euros(s.cents, t.locale)}</span>)} />
        {(due.length > 0 || earlierCents > 0) && (
          <Stat
            label={t('To collect')} value={euros(total(due), t.locale)}
            note={earlierCents > 0 && t('{amount} unpaid from earlier days', { amount: euros(earlierCents, t.locale) })}
            href={earlierCents > 0 ? `/v/${slug}/manage/clients?show=owing` : undefined}
          />
        )}
      </div>

      <div className="flex flex-col gap-4">
        {due.length > 0 && <Panel title={t('To collect')}>{due.map(row)}</Panel>}
        <Panel title={t('Collected')}>
          {paid.length === 0 && <p className="text-muted-foreground">{t('Nothing collected yet.')}</p>}
          {paid.slice(0, 20).map(row)}
          {paid.length > 20 && <More label={t('Show more')}>{paid.slice(20).map(row)}</More>}
        </Panel>
      </div>

      {query.sell && !selected && (
        <Sheet t={t} close={base} title={t('Sell pack')}><SellPack slug={slug} t={t} packs={packs} bare /></Sheet>
      )}

      {selected && (
        <>
          <CloseLink className="backdrop" href={base} aria-hidden tabIndex={-1} />
          <section className="sheet flex flex-col gap-4" key={selected.id} aria-label={t('Payment')}>
            <CloseLink className="close" href={base} escape aria-label={t('Close')}><X aria-hidden className="size-5" /></CloseLink>
            <div className="pr-10">
              <p className="m-0 break-all text-lg font-semibold">{name(selected)}</p>
              <p className="m-0 text-muted-foreground">{what(selected)}{selected.bookingAt && `, ${selected.bookingAt.toLocaleString(INTL[t.locale], { timeZone: venue.timezone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}</p>
            </div>
            <p className="m-0 text-3xl font-semibold">{euros(selected.cents, t.locale)}</p>
            {!selected.how ? (
              <ActionForm slug={slug} op={selected.kind === 'fee' ? 'fee' : selected.kind === 'event' ? 'signup' : 'paid'} submit={t('Mark as paid')} className="stack">
                <input type="hidden" name="id" value={selected.kind === 'booking' ? selected.bookingId : selected.id} />
                <Tender t={t} credit={credit} />
              </ActionForm>
            ) : <p className="m-0 text-muted-foreground">{selected.refunded ? t('Refunded') : ways[selected.how]}</p>}
            {selected.bookingId && selected.bookingAt && <Link href={`/v/${slug}/manage?day=${dayIn(selected.bookingAt, venue.timezone)}&booking=${selected.bookingId}`}>{t('View booking')}</Link>}
          </section>
        </>
      )}
    </>
  );
}
