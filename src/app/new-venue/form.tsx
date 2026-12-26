'use client';

import { startTransition, useActionState } from 'react';
import More from '@/components/more';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { dayLabel } from '@/lib/time';
import { create } from './actions';

const field = 'flex flex-col gap-1 text-sm font-medium';
const control = 'h-12 w-full font-normal';
// Monday first; 1–7 January 2024 run from Monday to Sunday
const DAYS = [1, 2, 3, 4, 5, 6, 0];

export default function VenueForm({ zones }: { zones: [string, string][] }) {
  const [state, action, pending] = useActionState(create, {});
  const t = useT();
  return (
    // onSubmit instead of action: the form isn’t cleared on error
    <form className="m-0 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }}>
      <label className={field}>{t('Venue name')}<input name="name" required maxLength={60} className={control} /></label>
      <label className={field}>{t('Where it is')}<select name="timezone" className={control}>{zones.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className={field}>{t('Opens')}<input type="time" name="from" defaultValue="10:00" required className={control} /></label>
        <label className={field}>{t('Closes')}<input type="time" name="to" defaultValue="22:00" required className={control} /></label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={field}>{t('Simulators')}<input type="number" name="simulators" min={1} max={20} defaultValue={2} required className={control} /></label>
        <label className={field}>{t('Euros per hour')}<input type="number" name="price" min={0} max={1000} step="0.01" inputMode="decimal" required className={control} /></label>
      </div>
      <div className="border-y">
        <More label={t('More options')}>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 font-medium">{t('Closed days')}</legend>
            <div className="chips">{DAYS.map((d) => <label key={d}><input type="checkbox" name="closed" value={d} />{dayLabel(`2024-01-0${d || 7}`, { weekday: 'short' }, t.locale)}</label>)}</div>
          </fieldset>
          <label className={`${field} w-full`}>{t('Bookings last')}<select name="slot" defaultValue="60" className={control}><option value="60">{t('{count} minutes', { count: 60 })}</option><option value="30">{t('{count} minutes', { count: 30 })}</option><option value="15">{t('{count} minutes', { count: 15 })}</option></select></label>
          <label className={`${field} w-full`}>{t('Players per simulator')}<input type="number" name="capacity" min={1} max={20} defaultValue={4} required className={control} /></label>
          <label className={`${field} w-full`}>{t('Owner’s email')}<input type="email" name="owner" placeholder={t('Leave empty if it’s you')} className={control} /></label>
        </More>
      </div>
      {state.error && <p className="m-0 text-sm text-destructive" role="alert">{state.error}</p>}
      <Button type="submit" disabled={pending} className="h-12 rounded-xl text-base">{pending ? t('Creating…') : t('Create venue')}</Button>
      <p className="m-0 text-center text-sm text-muted-foreground">{t('It goes live straight away. You can adjust prices and hours later.')}</p>
    </form>
  );
}
