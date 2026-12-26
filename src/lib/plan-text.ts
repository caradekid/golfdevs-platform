import type { T } from './i18n';
import type { Plan } from './membership';
import { dayLabel, euros, hhmm } from './time';

/** A plan's benefits as sentences. The day or time restriction, if any, goes last. */
export function planText(p: Plan, sims: { id: string; name: string }[], t: T) {
  const where = p.resourceIds ? sims.filter((s) => p.resourceIds!.includes(s.id)).map((s) => s.name).join(', ') : '';
  // 2023-01-01 was a Sunday, day 0
  const days = p.weekdays?.map((d) => dayLabel(`2023-01-0${d + 1}`, { weekday: 'short' }, t.locale)).join(', ');
  const hours = p.fromMin > 0 || p.toMin < 1440 ? { from: hhmm(p.fromMin), to: hhmm(p.toMin % 1440) } : null;
  return [
    p.includedMinutes ? t(where ? '{hours} h a month included on {sims}' : '{hours} h a month included', { hours: p.includedMinutes / 60, sims: where }) : '',
    p.discountPercent ? t('{percent}% off the rest', { percent: p.discountPercent }) : '',
    p.includedMinutes && p.guestCentsPerHour ? t('Each guest pays {price} per hour', { price: euros(p.guestCentsPerHour, t.locale) }) : '',
    days && hours ? t('Only {days} from {from} to {to}', { days, ...hours })
      : days ? t('Only {days}', { days })
        : hours ? t('Only from {from} to {to}', hours) : '',
  ].filter(Boolean);
}
