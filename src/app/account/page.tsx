import { redirect } from 'next/navigation';
import Shell from '@/components/shell';
import { getT } from '@/lib/i18n/server';
import { currentUser } from '@/lib/venue';
import Settings from './settings';

export default async function Account() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?back=/account');
  const t = await getT();
  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('Your account')}>
      <Settings user={user} />
    </Shell>
  );
}
