import type { T } from '@/lib/i18n';

/** deletionCheck writes these in English with the venue name already in; match them back to translate. */
const BLOCKERS = [
  'You\'re on the team at {venue}: the owner has to remove you first.',
  'You have upcoming bookings at {venue}: cancel them first.',
  'You still have a subscription at {venue}: you can delete your account once it ends.',
  'You\'re signed up to an event at {venue}: withdraw first.',
];

export function blockerText(t: T, english: string) {
  for (const template of BLOCKERS) {
    const [before, after] = template.split('{venue}');
    if (english.startsWith(before) && english.endsWith(after)) return t(template, { venue: english.slice(before.length, -after.length) });
  }
  return t(english);
}
