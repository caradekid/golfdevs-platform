import Link from 'next/link';
import Pending from '@/components/pending';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { memberAdmin } from '@/lib/membership';
import { planText } from '@/lib/plan-text';
import { addDays, dayLabel, euros, hhmm } from '@/lib/time';
import More from '@/components/more';
import { staffContext } from '../context';
import ActionForm from '../form';
import Tender from '../tender';
import { Line, PageHead, Panel, Sheet } from '../ui';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ subscriber?: string; plan?: string; signup?: string }> };

export default async function Members({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user, role } = await staffContext(slug);
  const data = await memberAdmin(venue, user.id);
  const t = await getT();
  const dayName = (d: number) => {
    const name = dayLabel(addDays('2024-01-07', d), { weekday: 'short' }, t.locale); // that date is a Sunday
    return name[0].toUpperCase() + name.slice(1);
  };
  const day = (date: Date) => date.toLocaleDateString(INTL[t.locale], { timeZone: venue.timezone });
  const selling = data.plans.filter((p) => p.active);

  const planFields = (p?: (typeof data.plans)[number], subscribed?: boolean) => (
    <>
      <label>{t('Name')} <input name="name" defaultValue={p?.name} required /></label>
      {subscribed ? <small>{t('It has subscribers, so its price and terms stay. For others, withdraw it and create another plan.')}</small> : (
        <>
          <label>{t('Monthly fee (€)')} <input type="number" name="price" min={1} step="0.01" defaultValue={p && p.priceCents / 100} required /></label>
          <label>{t('Hours included a month')} <input type="number" name="hours" min={0} step="0.25" defaultValue={(p?.includedMinutes ?? 0) / 60} /></label>
          <span className="chips"><span className="w-full text-[13px] font-medium">{t('Hours valid on')}</span>{data.resources.map((r) => <label key={r.id}><input type="checkbox" name="resource" value={r.id} defaultChecked={p?.resourceIds?.includes(r.id)} />{r.name}</label>)}</span>
          <label>{t('Discount on the rest (%)')} <input type="number" name="discount" min={0} max={100} defaultValue={p?.discountPercent ?? 0} /></label>
          <label>{t('Guest, per hour (€)')} <input type="number" name="guest" min={0} step="0.01" defaultValue={(p?.guestCentsPerHour ?? 0) / 100} /></label>
          <span className="chips"><span className="w-full text-[13px] font-medium">{t('Days')}</span>{[1, 2, 3, 4, 5, 6, 0].map((d) => <label key={d}><input type="checkbox" name="weekday" value={d} defaultChecked={p?.weekdays?.includes(d)} />{dayName(d)}</label>)}</span>
          <span className="grid grid-cols-2 gap-2">
            <label>{t('From')} <input type="time" name="from" defaultValue={hhmm(p?.fromMin ?? 0)} required /></label>
            <label>{t('To')} <input type="time" name="to" defaultValue={hhmm((p?.toMin ?? 0) % 1440)} required /></label>
          </span>
          <small>{t('No simulators or days ticked = all. 00:00 to 00:00 = all day.')}</small>
        </>
      )}
      <label>{t('Sign-up')}
        <select name="visibility" defaultValue={p?.visibility ?? 'public'}><option value="public">{t('Public on website')}</option><option value="link">{t('Link only')}</option><option value="staff">{t('Team only')}</option></select>
      </label>
    </>
  );

  const base = `/v/${slug}/manage/members`;
  const member = data.members.find((m) => m.id === query.subscriber);
  const plan = role === 'owner' ? data.plans.find((p) => p.id === query.plan) : undefined;
  const hoursText = (m: (typeof data.members)[number]) => t('{used} of {total} h used', { used: (m.used / 60).toLocaleString(INTL[t.locale]), total: (m.plan.includedMinutes / 60).toLocaleString(INTL[t.locale]) });
  const until = (m: (typeof data.members)[number]) => (m.endsAt ? t('ends {date}', { date: day(m.endsAt) }) : t('renews {date}', { date: day(m.renews) }));
  const due = (m: (typeof data.members)[number]) => m.fees.filter((f) => f.status === 'pending');

  return (
    <>
      <PageHead title={t('Subscriptions')}>
        <Link className="btn btn-primary" href={`${base}?signup=1`} scroll={false}>{t('Sign up at venue')}<Pending /></Link>
      </PageHead>

      <div className="panels">
        <Panel title={t('Subscribers')} className={role === 'owner' ? 'two' : 'all'}>
          {data.members.length === 0 && <p>{t('No subscribers yet.')}</p>}
          {data.members.map((m) => (
            <Line
              key={m.id} href={`${base}?subscriber=${m.id}`} title={<span className="block truncate">{m.email}</span>} sub={`${m.plan.name}, ${until(m)}`}
              value={due(m).length > 0 ? <span className="text-destructive">{t('Owes {amount}', { amount: euros(due(m).reduce((sum, f) => sum + f.amountCents, 0), t.locale) })}</span>
                : m.plan.includedMinutes > 0 ? <small>{hoursText(m)}</small> : undefined}
            />
          ))}
        </Panel>

        {role === 'owner' && (
          <Panel title={t('Plans')} action={<Link href={`${base}?plan=new`} scroll={false}>{t('Add plan')}</Link>}>
            {data.plans.filter((p) => p.active).map((p) => (
              <Line key={p.id} href={`${base}?plan=${p.id}`} title={p.name} sub={t('{price} a month', { price: euros(p.priceCents, t.locale) })} />
            ))}
            {data.plans.some((p) => !p.active) && (
              <More label={t('Withdrawn ({count})', { count: data.plans.filter((p) => !p.active).length })}>
                <div className="w-full">
            {data.plans.filter((p) => !p.active).map((p) => (
              <Line key={p.id} href={`${base}?plan=${p.id}`} title={p.name} muted sub={t('{price} a month', { price: euros(p.priceCents, t.locale) })} />
            ))}
                </div>
              </More>
            )}
          </Panel>
        )}
      </div>

      {query.signup && (
        <Sheet t={t} close={base} title={t('Sign up at venue')}>
          {selling.length === 0 ? <p className="hint">{t('No plans on sale.')}</p> : (
            <ActionForm slug={slug} op="assign" submit={t('Paid: sign up')} className="stack">
              <input type="email" name="email" placeholder={t('Player’s email')} aria-label={t('Player’s email')} required />
              <select name="planId" aria-label={t('Plan')}>{selling.map((p) => <option key={p.id} value={p.id}>{p.name}, {euros(p.priceCents, t.locale)}</option>)}</select>
              <Tender t={t} />
            </ActionForm>
          )}
        </Sheet>
      )}

      {member && (
        <Sheet key={member.id} t={t} close={base} title={member.email}>
          <p className="m-0">{member.plan.name}<br />{member.plan.includedMinutes > 0 && <>{hoursText(member)}<br /></>}{until(member)}</p>
          {due(member).map((f) => (
            <ActionForm key={f.id} slug={slug} op="fee" submit={t('Mark as paid')} className="stack">
              <input type="hidden" name="id" value={f.id} />
              <span>{t('Fee for {date} due: {amount}', { date: day(f.periodStart!), amount: euros(f.amountCents, t.locale) })}</span>
              <Tender t={t} />
            </ActionForm>
          ))}
          <ActionForm key={String(!!member.endsAt)} slug={slug} op="endMember" submit={member.endsAt ? t('Keep subscription') : t('End subscription')} primary={false}>
            <input type="hidden" name="id" value={member.id} />
            {!member.endsAt && <input type="hidden" name="leave" value="on" />}
          </ActionForm>
        </Sheet>
      )}

      {plan && (
        <Sheet key={plan.id} t={t} close={base} title={plan.name}>
          <p className="m-0">
            {t('{price} a month', { price: euros(plan.priceCents, t.locale) })}{!plan.active && ` ${t('(withdrawn)')}`}
            {planText(plan, data.resources, t).map((line) => <small key={line} className="block text-muted-foreground">{line}</small>)}
            <small className="block break-all text-muted-foreground">
              {plan.visibility === 'public' && t('Sold on the website')}
              {plan.visibility === 'staff' && t('Team sign-up only')}
              {plan.visibility === 'link' && t('Link only: {url}', { url: `/v/${slug}/members?plan=${plan.id}` })}
            </small>
          </p>
          <div>
            <More label={t('Edit plan')}>
              <ActionForm slug={slug} op="addPlan" submit={t('Save changes')} className="stack">
                <input type="hidden" name="id" value={plan.id} />
                {planFields(plan, data.members.some((m) => m.planId === plan.id))}
              </ActionForm>
            </More>
          </div>
          <ActionForm key={String(plan.active)} slug={slug} op="togglePlan" submit={plan.active ? t('Withdraw') : t('Sell again')} primary={false}>
            <input type="hidden" name="id" value={plan.id} />
            {!plan.active && <input type="hidden" name="active" value="on" />}
          </ActionForm>
        </Sheet>
      )}

      {role === 'owner' && query.plan === 'new' && (
        <Sheet t={t} close={base} title={t('Add plan')}>
          <ActionForm slug={slug} op="addPlan" submit={t('Create plan')} className="stack">
            {planFields()}
          </ActionForm>
        </Sheet>
      )}
    </>
  );
}
