import type { T } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { settings } from '@/lib/staff';
import { addDays, dayLabel, euros, hhmm } from '@/lib/time';
import More from '@/components/more';
import { staffContext } from '../context';
import ActionForm from '../form';
import { PageHead } from '../ui';
import PhotoForm from './photo-form';
import { liveMode, onlinePayments } from '@/lib/env';

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const clock = (m: number) => hhmm(m % 1440); // 24:00 is written 00:00
const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);
const priceText = (p: { centsPerSlot: number | null; durations: { minutes: number; cents: number }[] | null; groups: { players: number; cents: number }[] | null }, t: T) => [
  p.centsPerSlot !== null && euros(p.centsPerSlot, t.locale),
  p.durations?.map((d) => `${span(d.minutes)} ${euros(d.cents, t.locale)}`).join(', '),
  p.groups && t('per person per hour: {list}', { list: p.groups.map((g) => t('{count} pl. {price}', { count: g.players, price: euros(g.cents, t.locale) })).join(', ') }),
].filter(Boolean).join(', ');

function Amount({ name, label }: { name: string; label: string }) {
  return <label>{label} <input type="number" name={name} min={0} step="0.01" inputMode="decimal" placeholder="€" /></label>;
}

export default async function Settings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, user, role } = await staffContext(slug);
  const data = await settings(venue, user.id);
  const isOwner = role === 'owner';
  const t = await getT();
  const dayName = (d: number) => {
    const name = dayLabel(addDays('2024-01-07', d), { weekday: 'short' }, t.locale); // that date is a Sunday
    return name[0].toUpperCase() + name.slice(1);
  };

  return (
    <>
      <PageHead title={isOwner ? t('Settings') : t('Closures')} />
      <div className={isOwner ? 'modules' : undefined}>
      <section>
      {isOwner && (
        <>
          <article className="panel mb-4">
          <More label={t('Opening hours')}>
          <ActionForm slug={slug} op="hours" submit={t('Save hours')} className="stack">
            {WEEK.map((d) => {
              const h = data.hours.find((x) => x.weekday === d);
              return (
                <div key={d} className="grid w-full grid-cols-[4.5rem_1fr_1fr] items-center gap-2">
                  <label><input type="checkbox" name={`open${d}`} defaultChecked={!!h} /> {dayName(d)}</label>
                  <input type="time" name={`from${d}`} defaultValue={clock(h?.opensMin ?? 600)} aria-label={t('{day} opens', { day: dayName(d) })} />
                  <input type="time" name={`to${d}`} defaultValue={clock(h?.closesMin ?? 1320)} aria-label={t('{day} closes', { day: dayName(d) })} />
                </div>
              );
            })}
          </ActionForm>
          </More>
          <More label={t('Name and booking rules')}>
          <ActionForm slug={slug} op="rules" submit={t('Save')} className="stack">
            <label>{t('Name')} <input name="name" defaultValue={venue.name} required /></label>
            <label>{t('Days in advance')} <input type="number" name="maxAdvanceDays" min={0} max={90} defaultValue={venue.maxAdvanceDays} /></label>
            <label>{t('Upcoming bookings per player')} <input type="number" name="maxActiveBookings" min={1} max={50} defaultValue={venue.maxActiveBookings} /></label>
            <label>{t('Cancel up to (hours before)')} <input type="number" name="cancelNoticeHours" min={0} max={168} defaultValue={venue.cancelNoticeHours} /></label>
            <label>{t('How players pay')} <select name="pay" defaultValue={venue.payAtVenue ? 'venue' : 'online'}><option value="venue">{t('At the venue')}</option><option value="online">{t('Online')}</option></select></label>
            {liveMode() && !onlinePayments(venue) && <small>{t('Online payment starts once you connect your Stripe account.')}</small>}
          </ActionForm>
          </More>
          <More label={t('Address, logo and photo')}>
            <ActionForm slug={slug} op="address" submit={t('Save')} className="stack">
              <label>{t('Address')} <input name="address" defaultValue={venue.address ?? ''} maxLength={200} autoComplete="street-address" /></label>
            </ActionForm>
            <PhotoForm slug={slug} kind="logo" />
            <PhotoForm slug={slug} kind="photo" />
          </More>
          <More label={t('Business details')}>
            <ActionForm slug={slug} op="business" submit={t('Save')} className="stack">
              <label>{t('Business name')} <input name="legalName" defaultValue={venue.legalName ?? ''} maxLength={120} autoComplete="organization" /></label>
              <label>{t('Tax ID')} <input name="taxId" defaultValue={venue.taxId ?? ''} maxLength={20} /></label>
              <label>{t('Registered address')} <input name="legalAddress" defaultValue={venue.legalAddress ?? ''} maxLength={200} placeholder={venue.address ?? ''} /></label>
              <label>{t('Email')} <input type="email" name="contactEmail" defaultValue={venue.contactEmail ?? ''} maxLength={120} /></label>
              <small>{t('Players see these details.')}</small>
            </ActionForm>
          </More>
          </article>
        </>
      )}
      <article className="panel mb-4">
      <h2 className="!mt-0">{t('Closures and holidays')}</h2>
      {data.closures.length === 0 && <p className="hint">{t('No closures scheduled.')}</p>}
      {data.closures.map((c) => (
        <ActionForm key={c.id} slug={slug} op="removeClosure" submit={t('Remove')} primary={false} className="item">
          <input type="hidden" name="id" value={c.id} />
          <span>{dayLabel(c.day, { day: 'numeric', month: 'long', year: 'numeric' }, t.locale)}<small className="block">{c.reason}</small></span>
        </ActionForm>
      ))}
      <More label={t('Add closure')}>
        <ActionForm slug={slug} op="addClosure" submit={t('Add closure')} className="stack">
          <input type="date" name="day" required aria-label={t('Day')} />
          <input name="reason" placeholder={t('Reason')} aria-label={t('Reason')} />
        </ActionForm>
      </More>
      </article>

      </section>

      {isOwner && (
        <section>
          <h2 className="!mt-0">{t('Simulators and prices')}</h2>
          {(() => {
            const editor = (r: (typeof data.resources)[number] | null) => (
            <More key={r?.id ?? 'new'} label={r?.name ?? t('Add simulator')}>
              <ActionForm slug={slug} op="resource" submit={t('Save')} className="stack">
                <input type="hidden" name="id" value={r?.id ?? ''} />
                <label>{t('Name')} <input name="name" defaultValue={r?.name} required /></label>
                <label>{t('Type')} <select name="kind" defaultValue={r?.kind}><option value="private">{t('Private')}</option><option value="shared_seat">{t('Shared seat')}</option></select></label>
                <label>{t('Capacity')} <input type="number" name="capacity" min={1} max={20} defaultValue={r?.capacity ?? 4} /></label>
                <label>{t('Price')} <select name="priceMode" defaultValue={r?.priceMode}><option value="per_resource">{t('Per simulator')}</option><option value="per_player">{t('Per player')}</option></select></label>
                <label><input type="checkbox" name="active" defaultChecked={r?.active ?? true} /> {t('Active (can be booked)')}</label>
              </ActionForm>
              {r && (
                <>
                  {data.prices.filter((p) => p.resourceId === r.id).map((p) => (
                    <ActionForm key={p.id} slug={slug} op="removePrice" submit={t('Delete')} primary={false} className="item">
                      <input type="hidden" name="id" value={p.id} />
                      <span>{p.weekdays ? p.weekdays.map((d) => dayName(d)).join(', ') : t('Every day')}, {clock(p.fromMin)}–{clock(p.toMin)}<small className="block">{priceText(p, t)}</small></span>
                    </ActionForm>
                  ))}
                  <ActionForm slug={slug} op="addPrice" submit={t('Add price')} className="stack mt-2">
                    <input type="hidden" name="resourceId" value={r.id} />
                    <span className="grid grid-cols-2 gap-2">
                      <label>{t('From')} <input type="time" name="from" defaultValue="00:00" required /></label>
                      <label title={t('00:00 means midnight')}>{t('To')} <input type="time" name="to" defaultValue="00:00" required /></label>
                      <label className="col-span-2" title={t('Each slot lasts {minutes} min', { minutes: venue.slotMinutes })}>{t('Euros per slot')} <input type="number" name="euros" min={0} step="0.01" inputMode="decimal" /></label>
                    </span>
                    <span className="chips">{WEEK.map((d) => <label key={d}><input type="checkbox" name="weekday" value={d} />{dayName(d)}</label>)}</span>
                    <small>{t('No days ticked = all. A price for specific days overrides the general one.')}</small>
                    <More label={t('Cheaper the longer you play')}>
                      <small>{t('Total price for each length. Leave blank any without their own price, and leave "Euros per slot" empty.')}</small>
                      <span className="grid w-full grid-cols-2 gap-2">
                        {Array.from({ length: 8 }, (_, i) => (i + 1) * venue.slotMinutes).map((m) => <Amount key={m} name={`dur${m}`} label={span(m)} />)}
                      </span>
                    </More>
                    {r.capacity > 1 && (
                      <More label={t('By number of players')}>
                        <small>{t('Price per person per hour; leave "Euros per slot" empty. If you also set prices by length, those are for solo players: start at 2 players.')}</small>
                        <span className="grid w-full grid-cols-2 gap-2">
                          {Array.from({ length: r.capacity }, (_, i) => i + 1).map((n) => <Amount key={n} name={`grp${n}`} label={n === 1 ? t('1 player') : t('{count} players', { count: n })} />)}
                        </span>
                      </More>
                    )}
                  </ActionForm>
                </>
              )}
            </More>
            );
            const inactive = data.resources.filter((r) => !r.active);
            return (
              <>
                {[...data.resources.filter((r) => r.active), null].map((r) => <article key={r?.id ?? 'new'} className="panel mb-2 !px-4 !py-0">{editor(r)}</article>)}
                {inactive.length > 0 && (
                  <article className="panel mb-2 !px-4 !py-0">
                    <More label={t('Inactive ({count})', { count: inactive.length })}>
                      <div className="w-full">{inactive.map(editor)}</div>
                    </More>
                  </article>
                )}
              </>
            );
          })()}
        </section>
      )}
      </div>
    </>
  );
}
