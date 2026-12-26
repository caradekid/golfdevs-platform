import { getT } from '@/lib/i18n/server';
import { settings } from '@/lib/staff';
import More from '@/components/more';
import { staffContext } from '../context';
import ActionForm from '../form';
import { PageHead } from '../ui';

export default async function Groups({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, user } = await staffContext(slug);
  const sims = (await settings(venue, user.id)).resources.filter((r) => r.active);
  const step = venue.slotMinutes;
  const t = await getT();

  return (
    <div className="column">
      <PageHead title={t('Groups and weekly bookings')} />
      <p className="hint">{t('Several simulators at once, the same time over several weeks, or both. If any slot is taken, nothing is booked.')}</p>
      <article className="panel">
      <ActionForm slug={slug} op="series" submit={t('Book all')} className="stack">
        <label>{t('Name')} <input name="name" required /></label>
        <label>{t('Email')} <input type="email" name="email" required /></label>
        <span className="chips"><span className="w-full text-[13px] font-medium">{t('Simulators')}</span>{sims.map((r) => <label key={r.id}><input type="checkbox" name="resource" value={r.id} />{r.name}</label>)}</span>
        <label>{t('First day')} <input type="date" name="day" required /></label>
        <label>{t('Time')} <input type="time" name="time" step={step * 60} required /></label>
        <label>{t('Length')}{' '}
          <select name="slots">{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n * step} min</option>)}</select>
        </label>
        <label>{t('Consecutive weeks')} <input type="number" name="weeks" min={1} max={26} defaultValue={1} required /></label>
        <div className="w-full">
          <More label={t('Players and payment')}>
            <label>{t('Players per simulator')} <input type="number" name="players" min={1} defaultValue={1} required /></label>
            <label>{t('Payment')}{' '}
              <select name="pay"><option value="cash">{t('Paid in cash')}</option><option value="card">{t('Paid by card')}</option><option value="link">{t('One payment link per booking')}</option></select>
            </label>
          </More>
        </div>
      </ActionForm>
      </article>
    </div>
  );
}
