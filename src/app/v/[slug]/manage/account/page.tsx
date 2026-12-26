import Settings from '@/app/account/settings';
import { getT } from '@/lib/i18n/server';
import { staffContext } from '../context';

/** The same account settings, without leaving management. */
export default async function Account({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user } = await staffContext(slug);
  const t = await getT();
  return (
    <div className="column">
      <h1>{t('Your account')}</h1>
      <Settings user={user} />
    </div>
  );
}
