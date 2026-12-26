'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { remove } from './actions';

export default function DeleteForm({ balance }: { balance?: string }) {
  const [state, action, pending] = useActionState(remove, {});
  const t = useT();
  return (
    <form action={action} className="m-0 flex flex-col items-start gap-3">
      {balance && (
        <label className="flex items-start gap-2.5"><input type="checkbox" name="credit" value="yes" required className="mt-1 size-4 accent-primary" /> {t('I understand I’ll lose {balance} of credit.', { balance })}</label>
      )}
      <label className="flex items-start gap-2.5"><input type="checkbox" required className="mt-1 size-4 accent-primary" /> {t('I understand this can’t be undone.')}</label>
      <Button type="submit" variant="destructive" className="h-11 rounded-xl px-5" disabled={pending}>{t('Delete account')}</Button>
      {state.error && <span className="text-destructive" role="alert">{state.error}</span>}
    </form>
  );
}
