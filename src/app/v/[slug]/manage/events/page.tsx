import Link from 'next/link';
import Pending from '@/components/pending';
import { eventWhen } from '@/lib/event-text';
import { eventAdmin } from '@/lib/events';
import { getT } from '@/lib/i18n/server';
import { euros, hhmm } from '@/lib/time';
import More from '@/components/more';
import { staffContext } from '../context';
import ActionForm from '../form';
import { Line, PageHead, Panel, Sheet } from '../ui';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ event?: string }> };

export default async function Events({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user, role } = await staffContext(slug);
  const data = await eventAdmin(venue, user.id);
  const t = await getT();

  const fields = (e?: (typeof data.events)[number]) => (
    <>
      <label>{t('Name')} <input name="name" defaultValue={e?.name} required /></label>
      <label>{t('Day')} <input type="date" name="day" defaultValue={e?.startDay} required /></label>
      <span className="grid grid-cols-2 gap-2">
        <label>{t('From')} <input type="time" name="from" defaultValue={e && hhmm(e.startMin)} required /></label>
        <label>{t('To')} <input type="time" name="to" defaultValue={e && hhmm(e.endMin % 1440)} required /></label>
      </span>
      <label>{t('Places')} <input type="number" name="capacity" min={1} defaultValue={e?.capacity ?? 8} required /></label>
      <label>{t('Price per place, all dates (€)')} <input type="number" name="price" min={0} step="0.01" defaultValue={(e?.priceCents ?? 0) / 100} required /></label>
      <span className="chips"><span className="w-full text-[13px] font-medium">{t('Uses')}</span>{data.resources.map((r) => <label key={r.id}><input type="checkbox" name="resource" value={r.id} defaultChecked={e?.resourceIds?.includes(r.id)} />{r.name}</label>)}</span>
      <div className="w-full">
        <More label={t('More options')}>
          <label>{t('Description')} <input name="description" defaultValue={e?.description} /></label>
          <label>{t('Coach, if it is a lesson')} <input name="instructor" defaultValue={e?.instructor ?? ''} /></label>
          <label>{t('Consecutive weeks')} <input type="number" name="weeks" min={1} max={26} defaultValue={e?.weeks ?? 1} /></label>
          <label>{t('Location, if off-site')} <input name="location" defaultValue={e?.location ?? ''} /></label>
          {!e && <label><input type="checkbox" name="pairs" /> {t('Pairs (each place is one pair)')}</label>}
          <label><input type="checkbox" name="membersOnly" defaultChecked={e?.membersOnly} /> {t('Subscribers only')}</label>
          {!e && <label><input type="checkbox" name="force" /> {t('If there are bookings at those times, cancel and refund them')}</label>}
          {e && e.signups.length > 0 && <small>{t('A new date or place is emailed to who is signed up. A new price only applies to new sign-ups.')}</small>}
        </More>
      </div>
    </>
  );

  const base = `/v/${slug}/manage/events`;
  const e = data.events.find((x) => x.id === query.event);
  const where = (x: (typeof data.events)[number]) => x.location ?? (data.resources.filter((r) => x.resourceIds?.includes(r.id)).map((r) => r.name).join(', ') || t('no simulator'));
  const price = (x: (typeof data.events)[number]) => (x.priceCents ? euros(x.priceCents, t.locale) : t('Free'));
  const places = (x: (typeof data.events)[number]) => t('{count} of {total} places', { count: x.signups.length, total: x.capacity });

  return (
    <>
      <PageHead title={t('Events')}>
        {role === 'owner' && <Link className="btn btn-primary" href={`${base}?event=new`} scroll={false}>{t('Add event')}<Pending /></Link>}
      </PageHead>

      <Panel>
        {data.events.length === 0 && <p>{t('No events scheduled.')}</p>}
        {data.events.map((x) => (
          <Line
            key={x.id} href={`${base}?event=${x.id}`} title={x.name}
            sub={<>{eventWhen(x, t)}<span className="block">{where(x)}{x.membersOnly && `, ${t('subscribers only')}`}</span></>}
            value={<>{places(x)}<small>{price(x)}</small></>}
          />
        ))}
      </Panel>

      {e && (
        <Sheet key={e.id} t={t} close={base} title={e.name}>
          <p className="m-0">
            {e.instructor && <span className="block">{t('lesson with {name}', { name: e.instructor })}</span>}
            {e.membersOnly && <span className="block">{t('subscribers only')}</span>}
            {eventWhen(e, t)}<br />{where(e)}<br />{price(e)}, {places(e)}
          </p>
          <div>
            {e.signups.length > 0 && (
              <More label={t('Signed up ({count})', { count: e.signups.length })} open>
                {e.signups.map((s) => (
                  <ActionForm key={s.id} slug={slug} op="removeSignup" submit={t('Remove and refund')} primary={false} className="item">
                    <input type="hidden" name="id" value={s.id} />
                    <span>{s.email}{s.partnerName && ` + ${s.partnerName}`}{s.status === 'pending' ? ` ${t('(paying)')}` : s.paymentStatus === 'pending' && <span className="block text-muted-foreground">{t('unpaid')}</span>}</span>
                  </ActionForm>
                ))}
              </More>
            )}
            {role === 'owner' && (
              <More label={t('Edit event')}>
                <ActionForm slug={slug} op="editEvent" submit={t('Save changes')} className="stack">
                  <input type="hidden" name="id" value={e.id} />
                  {fields(e)}
                </ActionForm>
              </More>
            )}
            {role === 'owner' && (
              <More label={t('Cancel event')}>
                <ActionForm slug={slug} op="cancelEvent" submit={t('Cancel event')} danger className="stack">
                  <input type="hidden" name="id" value={e.id} />
                  <label><input type="checkbox" required /> {t('I confirm (sign-ups are refunded)')}</label>
                </ActionForm>
              </More>
            )}
          </div>
        </Sheet>
      )}

      {role === 'owner' && query.event === 'new' && (
        <Sheet t={t} close={base} title={t('Add event')}>
          <ActionForm slug={slug} op="addEvent" submit={t('Create event')} className="stack">
            {fields()}
          </ActionForm>
        </Sheet>
      )}
    </>
  );
}
