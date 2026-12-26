import { INTL, type T } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { proposals, type Details } from '@/lib/mcp-write';
import { dayLabel, person } from '@/lib/time';
import { staffContext } from '../context';
import ActionForm from '../form';
import { PageHead, Panel } from '../ui';

const title = (t: T, change: string) => ({
  book: t('New booking'), move: t('Move booking'), cancel: t('Cancel booking'), close_day: t('Close a day'), reopen_day: t('Reopen a day'),
} as Record<string, string>)[change] ?? change;

export default async function Approvals({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, user } = await staffContext(slug);
  const rows = await proposals(venue, user.id);
  const t = await getT();
  const at = (iso: string) => new Date(iso).toLocaleString(INTL[t.locale], { timeZone: venue.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const lines = (d: Details) => [
    d.from && `${d.from.sim}, ${at(d.from.at)}, ${d.from.who}`,
    d.sim && d.at && `${d.from ? '→ ' : ''}${d.sim}, ${at(d.at)}`,
    d.who && `${d.who}, ${d.minutes} min, ${t('{count} players', { count: d.players! })}`,
    d.day && `${dayLabel(d.day, { weekday: 'long', day: 'numeric', month: 'long' }, t.locale)}${d.reason ? `, ${d.reason}` : ''}`,
  ].filter(Boolean) as string[];
  return (
    <div className="column">
      <PageHead title={t('Approvals')} />
      {rows.length === 0 && <p>{t('Nothing is waiting for approval.')}</p>}
      {rows.length > 0 && (
        <Panel>
          {rows.map((r, i) => (
            <div key={r.id} className="line !items-start flex-wrap">
              <span className="min-w-0 flex-1 basis-60">
                <strong>{title(t, r.change)}</strong>
                {lines(r.details as Details).map((line) => <span key={line} className="block break-words">{line}</span>)}
                <small>{t('Asked by {person} with {app}', { person: r.name && !r.name.includes('@') ? r.name : t(person(r.email)), app: r.app })}</small>
              </span>
              <span className="flex flex-wrap items-start gap-2">
                <ActionForm slug={slug} op="discard" submit={t('Discard')} primary={false}><input type="hidden" name="id" value={r.id} /></ActionForm>
                <ActionForm slug={slug} op="approve" submit={t('Approve')} primary={i === 0}><input type="hidden" name="id" value={r.id} /></ActionForm>
              </span>
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}
