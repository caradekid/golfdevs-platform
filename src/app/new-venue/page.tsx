import Shell from '@/components/shell';
import { notFound, redirect } from 'next/navigation';
import { getT } from '@/lib/i18n/server';
import { isPlatformAdmin, TIMEZONES } from '@/lib/platform';
import { currentUser } from '@/lib/venue';
import VenueForm from './form';

export const generateMetadata = async () => ({ title: (await getT())('Add venue') });

export default async function NewVenuePage() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?back=/new-venue');
  if (!isPlatformAdmin(user.email)) notFound();
  const t = await getT();
  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('Add a venue')}>
      <VenueForm zones={Object.entries(TIMEZONES).map(([value, label]): [string, string] => [value, t(label)])} />
    </Shell>
  );
}
