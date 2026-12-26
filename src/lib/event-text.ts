import type { T } from './i18n';
import { dayLabel, hhmm } from './time';

/** When an event is, in one sentence. */
export function eventWhen(e: { startDay: string; startMin: number; endMin: number; weeks: number }, t: T) {
  const day = dayLabel(e.startDay, { weekday: 'long', day: 'numeric', month: 'long' }, t.locale);
  const hours = `${hhmm(e.startMin)}–${hhmm(e.endMin % 1440)}`;
  return e.weeks > 1 ? t('{weeks} weeks from {day}, {hours}', { weeks: e.weeks, day, hours }) : `${day}, ${hours}`;
}
