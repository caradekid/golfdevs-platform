import { getT } from '@/lib/i18n/server';

/** Credit to the project at the foot of the pages players see (TRADEMARKS.md). */
export default async function Credit() {
  const t = await getT();
  return <a href="https://golfdevs.com" className="text-muted-foreground">{t('Bookings by golfdevs')}</a>;
}
