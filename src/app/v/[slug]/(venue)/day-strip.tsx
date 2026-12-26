import Link from 'next/link';
import Pending from '@/components/pending';
import type { DayLevel, DayLoad } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { dayLabel } from '@/lib/time';
import { cn } from '@/lib/utils';
import DayNav from './day-nav';

const BAR: Record<DayLevel, string> = { low: 'bg-emerald-600', medium: 'bg-amber-500', high: 'bg-red-600', unavailable: 'bg-slate-300' };

/** A line per day: its colour and length say how busy it is. */
export default async function DayStrip({ slug, day, today, loads, moving }: { slug: string; day: string; today: string; loads: DayLoad[]; moving?: string }) {
  const t = await getT();
  const words: Record<DayLevel, string> = { low: t('Quiet'), medium: t('Getting busy'), high: t('Very busy'), unavailable: t('Not available') };
  const full = (d: string) => dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' }, t.locale);
  const describe = (l: DayLoad) => (l.level !== 'unavailable' && !l.free ? t('Fully booked') : words[l.level]);
  const chosen = loads.find((l) => l.day === day)!;
  return (
    <div>
      <DayNav day={day}>
        {loads.map((l) => (
          <Link
            key={l.day} href={`/v/${slug}?day=${l.day}${moving ? `&move=${moving}` : ''}`} scroll={false}
            aria-current={l.day === day ? 'date' : undefined} aria-label={`${full(l.day)}: ${describe(l)}`}
            className="group flex min-w-13 flex-1 flex-col items-center rounded-xl py-2 leading-tight text-foreground no-underline transition-colors hover:bg-muted aria-[current=date]:bg-primary aria-[current=date]:text-primary-foreground"
          >
            <span className="text-xs text-muted-foreground group-aria-[current=date]:text-primary-foreground">{l.day === today ? t('Today') : dayLabel(l.day, { weekday: 'short' }, t.locale)}</span>
            <span className="text-lg font-semibold">{Number(l.day.slice(8))}</span>
            {/* Month only when it changes */}
            <span className="h-4 text-xs">{(l.day === today || l.day.endsWith('-01')) && dayLabel(l.day, { month: 'short' }, t.locale)}</span>
            <span aria-hidden className="mt-1 h-1 w-8 overflow-hidden rounded-full bg-border">
              <span className={cn('block h-full rounded-full', BAR[l.level])} style={{ width: `${l.level === 'unavailable' ? 100 : Math.max(15, Math.round(l.share * 100))}%` }} />
            </span>
            <Pending />
          </Link>
        ))}
      </DayNav>
      <div className="mt-5 mb-3 flex flex-wrap items-baseline gap-x-3" aria-live="polite">
        <h2 className="m-0 text-base first-letter:uppercase">{full(day)}</h2>
        <p className="m-0 text-sm text-muted-foreground">
          {chosen.free === 0 ? describe(chosen) : chosen.free === 1 ? t('1 free slot') : t('{count} free slots', { count: chosen.free })}
        </p>
      </div>
    </div>
  );
}
