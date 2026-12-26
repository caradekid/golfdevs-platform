import { notFound } from 'next/navigation';
import { getT } from '@/lib/i18n/server';
import { members } from '@/lib/staff';
import More from '@/components/more';
import { staffContext } from '../context';
import ActionForm from '../form';
import { PageHead } from '../ui';

export default async function Team({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, user, role } = await staffContext(slug);
  if (role !== 'owner') notFound();
  const team = await members(venue, user.id);
  const t = await getT();
  const options = (
    <>
      <option value="staff">{t('Staff: calendar, bookings, closures')}</option>
      <option value="owner">{t('Owner: everything')}</option>
      <option value="player">{t('No Manage access')}</option>
    </>
  );
  return (
    <div className="column">
      <PageHead title={t('Team')} />
      <article className="panel">
      {team.map((m) => (
        <ActionForm key={`${m.userId}-${m.role}`} slug={slug} op="member" submit={t('Change')} primary={false} className="item">
          <span className="!basis-full">{m.email}</span>
          <input type="hidden" name="email" value={m.email} />
          <select name="role" defaultValue={m.role} aria-label={t('Role for {email}', { email: m.email })} className="min-w-0 flex-1 md:max-w-sm">{options}</select>
        </ActionForm>
      ))}
      <More label={t('Add person')}>
        <ActionForm slug={slug} op="member" submit={t('Add')} className="stack">
          <input type="email" name="email" placeholder={t('Email')} aria-label={t('Email')} required />
          <select name="role" aria-label={t('Role')}>{options}</select>
        </ActionForm>
      </More>
      </article>
    </div>
  );
}
