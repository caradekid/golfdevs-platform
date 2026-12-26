import Link from 'next/link';
import type { T } from '@/lib/i18n';
import type { weekLoad } from '@/lib/staff';
import { dayLabel, hhmm } from '@/lib/time';

/** The week at a glance: taken simulators per time. Each cell opens its day. */
export default function Week({ t, data, today, dayHref }: { t: T; data: Awaited<ReturnType<typeof weekLoad>>; today: string; dayHref: (day: string) => string }) {
  if (!data.times.length) return <p>{t('Closed this week.')}</p>;
  const label = (day: string) => dayLabel(day, { weekday: 'short', day: 'numeric' }, t.locale);
  return (
    <div className="calendar week fade-in">
      <table>
        <thead>
          <tr>
            <th>{t('Time')}</th>
            {data.days.map((d) => (
              <th key={d.day} scope="col" className={d.day === today ? '!bg-accent' : undefined}>
                <Link href={dayHref(d.day)}><span className="first-letter:uppercase">{label(d.day)}</span></Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.times.map((m, i) => (
            <tr key={m}>
              <th scope="row">{hhmm(m)}</th>
              {data.days.map((d) => {
                const n = d.taken[i];
                return (
                  <td key={d.day}>
                    {n === null ? (d.closed && i === 0 && <span className="block text-center text-muted-foreground">{t('Closed')}</span>) : (
                      <Link href={dayHref(d.day)} tabIndex={-1} className={n === 0 ? 'free' : n === data.sims ? 'booked text-center' : 'booked some text-center'}
                        aria-label={t('{day} at {time}: {count} of {total} taken', { day: label(d.day), time: hhmm(m), count: n, total: data.sims })}>
                        {n > 0 && `${n}/${data.sims}`}
                      </Link>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
