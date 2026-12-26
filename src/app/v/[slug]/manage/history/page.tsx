import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { historyEntry } from '@/lib/history';
import { history } from '@/lib/staff';
import { person } from '@/lib/time';
import { staffContext } from '../context';
import { PageHead, Panel } from '../ui';

export default async function History({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, user } = await staffContext(slug);
  const rows = await history(venue, user.id);
  const t = await getT();
  // Grouped by day: the date appears once and each line only needs the time
  const format = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleString(INTL[t.locale], { ...options, timeZone: venue.timezone });
  const days = new Map<string, typeof rows>();
  for (const r of rows) {
    const day = format(r.at, { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(day, [...(days.get(day) ?? []), r]);
  }
  return (
    <>
      <PageHead title={t('History')} />
      {rows.length === 0 && <p>{t('No activity yet.')}</p>}
      <div className="flex flex-col gap-4">
        {[...days].map(([day, list]) => (
          <Panel key={day} title={day[0].toUpperCase() + day.slice(1)}>
            {list.map(({ action, detail, ...r }) => {
              const entry = historyEntry(action, detail, t);
              return (
                <div key={r.id} className="line !items-start">
                  <small className="w-11 flex-none pt-0.5 tabular-nums">{format(r.at, { hour: '2-digit', minute: '2-digit' })}</small>
                  <span className="min-w-0 flex-1 md:flex md:justify-between md:gap-4">
                    <span className="block min-w-0"><strong>{entry.action}</strong>{entry.detail && <span className="block">{entry.detail}</span>}</span>
                    <small className="md:text-right">{t(person(r.actor))}{r.via && `, ${t('via {name}', { name: r.via })}`}</small>
                  </span>
                </div>
              );
            })}
          </Panel>
        ))}
      </div>
    </>
  );
}
