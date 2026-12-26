import { notFound } from 'next/navigation';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { report } from '@/lib/analytics';
import { addDays, dayLabel, euros, person } from '@/lib/time';
import More from '@/components/more';
import RevenueChart from '@/components/revenue-chart';
import { staffContext } from '../context';
import { PageHead, Panel, Stat, Stepper } from '../ui';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ month?: string }> };
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const pct = (busy: number, open: number) => (open ? Math.round((busy / open) * 100) : 0);

export default async function Dashboard({ params, searchParams }: Props) {
  const { slug } = await params;
  const { month } = await searchParams;
  const { venue, user, role } = await staffContext(slug);
  if (role !== 'owner') notFound();
  const r = await report(venue, user.id, month);
  const base = `/v/${slug}/manage/dashboard`;
  const t = await getT();
  const dayName = (d: number) => {
    const name = dayLabel(addDays('2024-01-07', d), { weekday: 'short' }, t.locale); // that date is a Sunday
    return name[0].toUpperCase() + name.slice(1);
  };
  const money = (cents: number) => euros(cents, t.locale);

  const busy = r.bySim.reduce((sum, s) => sum + s.busy, 0);
  const open = r.bySim.reduce((sum, s) => sum + s.open, 0);
  const hours = [...new Set(Object.keys(r.heat).map((k) => Number(k.split('-')[1])))].sort((a, b) => a - b);
  // The scale tops out at the busiest band, so they stand apart even when occupancy is low
  const peak = Math.max(1, ...Object.values(r.heat).map((c) => pct(c.busy, c.open)));
  // The month in progress is compared with the same days of the one before
  const before = r.untilToday ? r.previousDaily[Math.min(r.daily.length, r.previousDaily.length) - 1] : r.previousDaily.at(-1)!;
  const change = before > 0 && r.daily.length ? Math.round(((r.net - before) / before) * 100) : null;
  const monthName = (day: string) => dayLabel(day, { month: 'long' }, t.locale);
  const previousName = monthName(`${r.prev}-01`);
  const concepts = r.byConcept.filter((c) => c.cents !== 0);
  const shares = r.net > 0 && concepts.every((c) => c.cents > 0);
  const shade = (share: number) => `color-mix(in srgb, var(--primary) ${share}%, #edf0f4)`;
  const heatTable = (numbers: boolean) => (
    <table className={numbers ? undefined : 'map'}>
      <thead><tr><th aria-label={t('Day')} />{hours.map((h) => <th key={h} scope="col" className={numbers ? 'n' : undefined}>{h}</th>)}</tr></thead>
      <tbody>
        {WEEK.map((d) => (
          <tr key={d}>
            <th scope="row">{dayName(d)}</th>
            {hours.map((h) => {
              const c = r.heat[`${d}-${h}`];
              if (numbers) return <td key={h} className="n">{c ? pct(c.busy, c.open) : '–'}</td>;
              const value = c ? pct(c.busy, c.open) : 0;
              return (
                <td
                  key={h} title={c ? t('{day} {hour}:00 · {value}% booked', { day: dayName(d), hour: h, value }) : t('{day} {hour}:00 · closed', { day: dayName(d), hour: h })}
                  style={{ background: c ? shade(Math.round((value / peak) * 100)) : 'transparent' }}
                />
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );

  const occupancy = busy && pct(busy, open) === 0 ? t('under 1%') : `${pct(busy, open)}%`;
  const hoursNote = { busy: (busy / 60).toLocaleString(INTL[t.locale]), open: (open / 60).toLocaleString(INTL[t.locale]) };
  const changed = change === null ? null : r.untilToday
    ? t('{change} on the same days of {month}', { change: `${change > 0 ? '+' : ''}${change}%`, month: previousName })
    : t('{change} on {month}', { change: `${change > 0 ? '+' : ''}${change}%`, month: previousName });

  return (
    <>
      <PageHead title={t('Dashboard')}>
        <Stepper
          t={t} label={dayLabel(r.first, { month: 'long', year: 'numeric' }, t.locale)}
          prev={{ href: `${base}?month=${r.prev}`, label: t('Previous month') }} next={{ href: `${base}?month=${r.next}`, label: t('Next month') }}
        />
      </PageHead>

      {/* The key makes the figures animate in again when the month changes */}
      <div className="fade-in" key={r.first}>
        <div className="stats">
          <Stat
            label={t('Charged minus refunded')} value={money(r.net)}
            note={changed && <span className={change! > 0 ? 'text-[#0b7a4b]' : change! < 0 ? 'text-destructive' : undefined}>{changed}</span>}
          />
          <Stat label={t('Occupancy')} value={occupancy} note={r.untilToday ? t('{busy} h of {open}, to date', hoursNote) : t('{busy} h of {open}', hoursNote)} />
          <Stat
            label={t('Bookings')} value={String(r.bookings)} href={`/v/${slug}/manage`}
            note={r.cancelled === 1 ? t('1 cancelled or expired unpaid') : t('{count} cancelled or expired unpaid', { count: r.cancelled })}
          />
          <Stat
            label={t('Subscribers now')} value={String(r.members.now)} href={`/v/${slug}/manage/members`}
            note={t('{joined} joined, {left} left this month', { joined: r.members.joined, left: r.members.left })}
          />
        </div>

        <div className="panels">
          <Panel title={t('Revenue')} className="two">
            <p className="m-0 mb-4 text-sm text-muted-foreground">{t('{charged} charged, {refunded} refunded', { charged: money(r.charged), refunded: money(r.refunded) })}</p>
            {r.daily.length > 0 ? <RevenueChart first={r.first} days={r.monthDays} current={r.daily} previous={r.previousDaily} name={monthName(r.first)} previousName={previousName} />
              : <p>{t('No bookings in this period.')}</p>}
          </Panel>
          <Panel title={t('Where it comes from')}>
            {concepts.map((c) => (
              <div key={c.name} className="line">
                <span className="min-w-0 flex-1">
                  <strong>{t(c.name)}</strong>
                  {shares && <span aria-hidden className="share"><i style={{ width: `${Math.round((c.cents / r.net) * 100)}%` }} /></span>}
                </span>
                <span className="line-value">{money(c.cents)}{shares && <small>{Math.round((c.cents / r.net) * 100)}%</small>}</span>
              </div>
            ))}
            <More label={t('More about money')}>
              <ul className="m-0 w-full list-none p-0 text-muted-foreground">
                <li>{t('Online {online}, at venue {venue}', { online: money(r.byMethod.online), venue: money(r.byMethod.venue) })}</li>
                <li>{t('Extras on this month’s bookings: {amount}', { amount: money(r.extras) })}</li>
                <li>{t('Active monthly fees: {amount}', { amount: money(r.members.monthly) })}</li>
                <li>{t('Unspent pack and gift credit: {amount}', { amount: money(r.owed) })}</li>
              </ul>
            </More>
          </Panel>

          <Panel title={t('When it fills up')} className="two">
            {hours.length === 0 || busy === 0 ? <p>{open ? t('No bookings in this period.') : t('No opening hours in this period.')}</p> : (
              <>
                <div className="data-table">{heatTable(false)}</div>
                <p className="row mt-2"><small>0%</small><span className="legend">{[0, 20, 40, 60, 80, 100].map((step) => <i key={step} style={{ background: shade(step) }} />)}</span><small>{peak}%</small></p>
                <details><summary>{t('See the numbers (%)')}</summary><div className="data-table">{heatTable(true)}</div></details>
              </>
            )}
          </Panel>
          <Panel title={t('Occupancy by simulator')}>
            <div className="data-table">
              <table>
                <tbody>
                  {r.bySim.map((s) => (
                    <tr key={s.id}>
                      <th scope="row">{s.name}</th>
                      <td style={{ width: '50%' }}><div className="bars"><span style={{ width: `${pct(s.busy, s.open)}%` }} /></div></td>
                      <td className="n">{pct(s.busy, s.open)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title={t('Top spenders')} className="two">
            <p className="text-muted-foreground">{t('Players who paid this month: {total}. For the first time: {fresh}.', { total: r.customers.total, fresh: r.customers.fresh })}</p>
            {r.customers.top.map(([email, cents]) => (
              <div key={email} className="line !min-h-11"><span className="min-w-0 flex-1">{t(person(email))}</span><span className="line-value">{money(cents)}</span></div>
            ))}
          </Panel>
          <Panel title={t('Download (CSV)')}>
            <p className="row">
              <a className="btn" href={`${base}/export?type=movements&month=${r.month}`} download>{t('Payments and refunds')}</a>
              <a className="btn" href={`${base}/export?type=bookings&month=${r.month}`} download>{t('Bookings')}</a>
            </p>
            <p><small className="text-muted-foreground">{t('A summary for your accountant, not invoices.')}</small></p>
          </Panel>
        </div>
      </div>
    </>
  );
}
