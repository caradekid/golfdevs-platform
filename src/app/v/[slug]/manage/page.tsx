import Pending from '@/components/pending';
import { X } from 'lucide-react';
import Link from 'next/link';
import { getT } from '@/lib/i18n/server';
import { clientFile } from '@/lib/clients';
import { creditOnBooking } from '@/lib/credit';
import { calendar, weekLoad } from '@/lib/staff';
import { addDays, dayIn, dayLabel, euros, hhmm, person, weekdayOf, zonedToUtc, hasEmail } from '@/lib/time';
import CloseLink from '@/components/close-link';
import More from '@/components/more';
import { staffContext } from './context';
import { PageHead, Sheet, Stepper } from './ui';
import ScrollTo from './scroll-to';
import SeriesForm from './series-form';
import ActionForm from './form';
import Tender from './tender';
import Week from './week';
import { paysAtVenue } from '@/lib/env';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string; day?: string; booking?: string; new?: string; time?: string; for?: string; series?: string }>;
};

export default async function Calendar({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user } = await staffContext(slug);
  const t = await getT();
  const today = dayIn(new Date(), venue.timezone);
  const day = query.day && /^\d{4}-\d{2}-\d{2}$/.test(query.day) && !Number.isNaN(Date.parse(query.day)) ? query.day : today;
  const data = await calendar(venue, user.id, day);
  // Coming from a client's file: the booking form arrives filled in with that person
  const client = query.for ? await clientFile(venue, user.id, query.for) : null;
  const keep = client ? `&for=${encodeURIComponent(client.id)}` : '';
  const base = `/v/${slug}/manage?day=${day}${keep}`;
  const week = query.view === 'week';
  const monday = addDays(day, -((weekdayOf(day) + 6) % 7));
  const load = week ? await weekLoad(venue, user.id, monday) : null;
  const view = week ? '&view=week' : '';
  const span = week ? 7 : 1;

  const step = venue.slotMinutes;
  const minuteOf = (date: Date) => Math.round((date.getTime() - zonedToUtc(day, 0, venue.timezone).getTime()) / 60_000);
  // Opening hours may have changed since a booking was made: none is left out of view
  const opens = Math.min(data.hours?.opensMin ?? 1440, ...data.bookings.map((b) => Math.max(0, minuteOf(b.startsAt))));
  const closes = Math.max(data.hours?.closesMin ?? 0, ...data.bookings.map((b) => Math.min(1440, minuteOf(b.endsAt))));
  const rows: number[] = [];
  for (let m = opens; m < closes; m += step) rows.push(m);

  const columns = data.resources.filter((r) => r.active || data.bookings.some((b) => b.resourceId === r.id));
  const selected = data.bookings.find((b) => b.id === query.booking);
  // The row of the current time, when the day shown is today
  const now = day === today ? minuteOf(new Date()) : undefined;
  const nowRow = now === undefined ? 0 : Math.max(0, rows.filter((m) => m <= now).length - 1);
  // From the header button no cell was chosen: the form asks for simulator and time
  const anyCell = query.new === 'any';
  const sims = data.resources.filter((r) => r.active);
  const newSim = anyCell ? sims[0] : columns.find((r) => r.id === query.new && r.active);
  const newStart = anyCell ? rows.find((m) => now === undefined || m >= now) ?? rows[0] : Number(query.time);
  const booking = !!newSim && rows.includes(newStart) && !data.closed;
  const money = (b: (typeof data.bookings)[number]) =>
    b.status === 'pending' ? t('paying now')
      : b.paymentStatus === 'pending' ? t('unpaid')
        : b.paymentStatus === 'paid' ? (b.method === 'venue' ? t('paid at venue') : t('paid online')) : t('no charge');
  const extrasOf = (id: string) => data.items.filter((i) => i.bookingId === id).map((i) => i.name).join(', ');
  const deskPaid = (id: string) => data.items.filter((i) => i.bookingId === id).reduce((sum, i) => sum + (i.deskCents ?? 0), 0);
  // en-GB on purpose: also the value of the time input, and reads the same in every language
  const time = (date: Date) => date.toLocaleTimeString('en-GB', { timeZone: venue.timezone, hour: '2-digit', minute: '2-digit' });

  const close = <CloseLink className="close" href={base} escape aria-label={t('Close')}><X aria-hidden className="size-5" /></CloseLink>;
  // Tapping outside the sheet also closes it
  const backdrop = <CloseLink className="backdrop" href={base} aria-hidden tabIndex={-1} />;

  return (
    <>
      <PageHead title={t('Calendar')}>
        <Stepper
          t={t} label={week
            ? `${dayLabel(monday, { day: 'numeric', month: 'short' }, t.locale)} – ${dayLabel(addDays(monday, 6), { day: 'numeric', month: 'short' }, t.locale)}`
            : dayLabel(day, { weekday: 'short', day: 'numeric', month: 'long' }, t.locale)}
          prev={{ href: `/v/${slug}/manage?day=${addDays(day, -span)}${keep}${view}`, label: week ? t('Previous week') : t('Previous day') }}
          next={{ href: `/v/${slug}/manage?day=${addDays(day, span)}${keep}${view}`, label: week ? t('Next week') : t('Next day') }}
          today={day !== today ? `/v/${slug}/manage?day=${today}${keep}${view}` : undefined}
        />
        <Link className="btn" href={week ? base : `${base}&view=week`}>{week ? t('Day view') : t('Week view')}<Pending /></Link>
        {!data.closed && rows.length > 0 && <Link className="btn btn-primary" href={`${base}&new=any`} scroll={false}>{t('New booking')}<Pending /></Link>}
      </PageHead>
      {!week && data.closed && <p className="notice">{t('Closed: {reason}', { reason: data.closed.reason })}</p>}
      {client && <p className="notice">{t('Pick a free time to book for {name}.', { name: client.name })} <Link href={`/v/${slug}/manage?day=${day}`}>{t('Stop')}</Link></p>}

      {(selected || booking) && backdrop}
      {selected?.eventName && (
        <section className="sheet" aria-label={t('Event')}>
          {close}
          <p className="m-0 mb-1 text-lg font-semibold">{selected.eventName}</p>
          <p className="m-0 mb-3 text-muted-foreground">{time(selected.startsAt)}–{time(selected.endsAt)}</p>
          <Link href={`/v/${slug}/manage/events`}>{t('View event')}</Link>
        </section>
      )}
      {selected && !selected.eventName && (
        <section className="sheet" key={selected.id} aria-label={t('Booking')}>
          {close}
          <p className="m-0 mb-1 text-lg font-semibold">{selected.name}</p>
          <p className="m-0 text-muted-foreground">{time(selected.startsAt)}–{time(selected.endsAt)}, {euros(selected.priceCents, t.locale)}</p>
          <p className="m-0 mb-3 font-medium first-letter:uppercase">{money(selected)}{selected.noShow && <span className="block text-destructive">{t('Did not turn up')}</span>}</p>
          {selected.status === 'confirmed' && selected.startsAt <= new Date() && (
            <ActionForm key={String(selected.noShow)} slug={slug} op="noShow" submit={selected.noShow ? t('Mark as came') : t('Mark as no-show')} primary={false}>
              <input type="hidden" name="id" value={selected.id} />
              <input type="hidden" name="value" value={selected.noShow ? 'no' : 'yes'} />
            </ActionForm>
          )}
          {selected.paymentStatus === 'pending' && selected.status === 'confirmed' && (
            <ActionForm slug={slug} op="paid" submit={t('Mark as paid at venue')}>
              <input type="hidden" name="id" value={selected.id} />
              <Tender t={t} credit={await creditOnBooking(venue, selected.id)} />
            </ActionForm>
          )}
          {selected.status === 'confirmed' && data.addons.length > 0 && (
            <More label={t('Sell extra')}>
              <ActionForm slug={slug} op="sellExtra" submit={t('Sell extra')} primary={false} className="stack">
                <input type="hidden" name="id" value={selected.id} />
                <select name="addonId" aria-label={t('Extra')}>{data.addons.map((a) => <option key={a.id} value={a.id}>{a.name}, {euros(a.priceCents, t.locale)}</option>)}</select>
                <Tender t={t} />
              </ActionForm>
            </More>
          )}
          <More label={t('Details')}>
            <p className="m-0">{t(person(selected.email))}<br />{t('Players: {count}', { count: selected.players })}{extrasOf(selected.id) && <><br />{t('Extras: {list}', { list: extrasOf(selected.id) })}</>}</p>
            {!paysAtVenue(venue) && selected.paymentStatus === 'pending' && selected.status === 'confirmed' && (
              <p className="m-0 break-all">{t('Payment link:')} <Link href={`/v/${slug}/pay/${selected.paymentId}`}>/v/{slug}/pay/{selected.paymentId}</Link></p>
            )}
          </More>
          {selected.status === 'confirmed' && (
            <More label={t('Move')}>
              <ActionForm slug={slug} op="move" submit={t('Move booking')} className="stack">
                <input type="hidden" name="id" value={selected.id} />
                <label>{t('Simulator')}
                  <select name="resourceId" defaultValue={selected.resourceId}>
                    {data.resources.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
                <label>{t('Day')} <input type="date" name="day" defaultValue={day} required /></label>
                <label>{t('Time')} <input type="time" name="time" defaultValue={time(selected.startsAt)} step={step * 60} required /></label>
              </ActionForm>
            </More>
          )}
          <More label={t('Cancel')}>
            <ActionForm slug={slug} op="cancel" submit={t('Cancel booking')} danger className="stack">
              <input type="hidden" name="id" value={selected.id} />
              <input type="hidden" name="day" value={day} />
              {deskPaid(selected.id) > 0 && <p className="m-0">{t('Give back {amount} for extras at the venue', { amount: euros(deskPaid(selected.id), t.locale) })}</p>}
              <label>
                <input type="checkbox" required />{' '}
                {selected.paymentStatus !== 'paid' || !selected.paidCents ? t('I confirm')
                  : selected.method === 'venue' ? t('I confirm (refund {amount} at venue)', { amount: euros(selected.paidCents, t.locale) })
                    : t('I confirm (refund {amount})', { amount: euros(selected.paidCents, t.locale) })}
              </label>
            </ActionForm>
            {selected.seriesId && (
              <ActionForm slug={slug} op="cancelSeries" submit={t('Cancel whole series')} danger className="stack">
                <input type="hidden" name="id" value={selected.seriesId} />
                <input type="hidden" name="day" value={day} />
                <label><input type="checkbox" required /> {t('I confirm (all remaining)')}</label>
              </ActionForm>
            )}
          </More>
        </section>
      )}

      {booking && (
        <section className="sheet" key={`${query.new}-${newStart}`} aria-label={t('New booking')}>
          {close}
          <p className="m-0 mb-1 text-lg font-semibold">{t('New booking')}</p>
          <p className="m-0 mb-3 text-muted-foreground first-letter:uppercase">{anyCell ? dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' }, t.locale) : `${newSim.name}, ${hhmm(newStart)}`}</p>
          <ActionForm slug={slug} op="book" submit={t('Book')} className="stack">
            <input type="hidden" name="day" value={day} />
            {anyCell ? (
              <span className="grid grid-cols-2 gap-2">
                <label>{t('Simulator')} <select name="resourceId">{sims.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
                <label>{t('Time')} <select name="startMin" defaultValue={newStart}>{rows.map((m) => <option key={m} value={m}>{hhmm(m)}</option>)}</select></label>
              </span>
            ) : (
              <>
                <input type="hidden" name="resourceId" value={newSim.id} />
                <input type="hidden" name="startMin" value={newStart} />
              </>
            )}
            <input name="name" placeholder={t('Name')} aria-label={t('Name')} autoComplete="off" defaultValue={client?.name} required />
            {client && !hasEmail(client.email) ? <input type="hidden" name="email" value={client.email} /> : (
              <>
                <input type="email" name="email" placeholder={t('Email (optional)')} aria-label={t('Email (optional)')} defaultValue={client?.email} />
                {!client && <input type="tel" name="phone" placeholder={t('Mobile (optional)')} aria-label={t('Mobile (optional)')} autoComplete="off" />}
              </>
            )}
            <div className="w-full">
              <More label={t('Length, players and payment')}>
                <label>{t('Length')}
                  <select name="slots">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n * step} min</option>)}
                  </select>
                </label>
                <label>{t('Players')} <input type="number" name="players" min={1} max={anyCell ? Math.max(...sims.map((r) => r.capacity)) : newSim.capacity} defaultValue={1} /></label>
                <label>{t('Payment')}
                  <select name="pay" defaultValue={paysAtVenue(venue) ? 'later' : 'cash'}>
                    <option value="later">{t('Pay at the venue')}</option><option value="cash">{t('Paid in cash')}</option><option value="card">{t('Paid by card')}</option>
                    {!paysAtVenue(venue) && <option value="link">{t('Send payment link')}</option>}
                  </select>
                </label>
              </More>
            </div>
          </ActionForm>
          <p className="m-0 mt-4 text-sm"><Link href={`${base}&series=1`} scroll={false}>{t('Several simulators or weeks')}</Link></p>
        </section>
      )}

      {query.series && (
        <Sheet t={t} close={base} title={t('Group or weekly booking')}>
          <p className="m-0 text-sm text-muted-foreground">{t('If any slot is taken, nothing is booked.')}</p>
          <SeriesForm slug={slug} t={t} sims={sims} step={step} day={day} />
        </Sheet>
      )}

      {load ? <Week t={t} data={load} today={today} dayHref={(d) => `/v/${slug}/manage?day=${d}${keep}`} /> : rows.length === 0 ? <p>{t('Closed this day.')}</p> : (
        <div className="calendar fade-in" key={day}>
          {now !== undefined && <ScrollTo row={Math.max(0, nowRow - 1)} />}
          <table>
            <thead><tr><th>{t('Time')}</th>{columns.map((r) => <th key={r.id} scope="col">{r.active ? r.name : t('{name} (inactive)', { name: r.name })}</th>)}</tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m}>
                  <th scope="row">{hhmm(m)}</th>
                  {columns.map((r) => {
                    const hits = data.bookings.filter((b) => b.resourceId === r.id && minuteOf(b.startsAt) < m + step && minuteOf(b.endsAt) > m);
                    return (
                      <td key={r.id}>
                        {hits.map((b) => (
                          <Link key={b.id} className="booked" href={`${base}&booking=${b.id}`} scroll={false}>
                            {b.eventName ?? b.name}{extrasOf(b.id) && <small className="block">{t('+extras')}</small>}{b.noShow && <small className="block">{t('no-show')}</small>}{(b.status === 'pending' || b.paymentStatus === 'pending') && <small className="block">{money(b)}</small>}
                            <Pending />
                          </Link>
                        ))}
                        {!hits.length && r.active && !data.closed && (
                          <Link className="free" href={`${base}&new=${r.id}&time=${m}`} scroll={false} aria-label={t('Book {name} at {time}', { name: r.name, time: hhmm(m) })}>+<Pending /></Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
