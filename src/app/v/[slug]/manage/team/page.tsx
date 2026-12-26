import Link from 'next/link';
import { notFound } from 'next/navigation';
import Pending from '@/components/pending';
import { getT } from '@/lib/i18n/server';
import { members } from '@/lib/staff';
import { staffContext } from '../context';
import ActionForm from '../form';
import { Line, PageHead, Panel, Sheet } from '../ui';

export default async function Team({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ person?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user, role } = await staffContext(slug);
  if (role !== 'owner') notFound();
  const team = await members(venue, user.id);
  const t = await getT();
  const base = `/v/${slug}/manage/team`;
  const access = (r: string) => (r === 'owner' ? t('Owner: everything') : t('Staff: calendar, bookings, closures'));
  const options = (
    <>
      <option value="staff">{access('staff')}</option>
      <option value="owner">{access('owner')}</option>
      <option value="player">{t('No Manage access')}</option>
    </>
  );
  const chosen = team.find((m) => m.userId === query.person);
  return (
    <>
      <PageHead title={t('Team')}>
        <Link className="btn btn-primary" href={`${base}?person=new`} scroll={false}>{t('Add person')}<Pending /></Link>
      </PageHead>
      <Panel>
        {team.map((m) => <Line key={m.userId} href={`${base}?person=${encodeURIComponent(m.userId)}`} title={m.email} sub={access(m.role)} />)}
      </Panel>

      {chosen && (
        <Sheet key={chosen.userId} t={t} close={base} title={chosen.email}>
          <ActionForm key={chosen.role} slug={slug} op="member" submit={t('Save')} className="stack">
            <input type="hidden" name="email" value={chosen.email} />
            <select name="role" defaultValue={chosen.role} aria-label={t('Role for {email}', { email: chosen.email })}>{options}</select>
          </ActionForm>
        </Sheet>
      )}

      {query.person === 'new' && (
        <Sheet t={t} close={base} title={t('Add person')}>
          <ActionForm slug={slug} op="member" submit={t('Add')} className="stack">
            <input type="email" name="email" placeholder={t('Email')} aria-label={t('Email')} required />
            <select name="role" aria-label={t('Role')}>{options}</select>
          </ActionForm>
        </Sheet>
      )}
    </>
  );
}
