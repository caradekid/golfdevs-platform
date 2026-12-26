'use client';

import { useActionState, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { cancelBooking } from '../../actions';

export default function CancelButton({ slug, id }: { slug: string; id: string }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [state, action, pending] = useActionState(cancelBooking.bind(null, slug, id), {});
  if (!asking) return <Button type="button" variant="ghost" className="h-10 rounded-lg px-3 text-destructive" onClick={() => setAsking(true)}>{t('Cancel booking')}</Button>;
  return (
    <form action={action} className="m-0 flex flex-wrap items-center gap-2">
      <span>{t('Sure?')}</span>
      <Button type="submit" className="h-10 rounded-lg px-4" disabled={pending}>{t('Yes, cancel')}</Button>
      <Button type="button" variant="outline" className="h-10 rounded-lg px-4" onClick={() => setAsking(false)}>{t('No')}</Button>
      {state.error && <span className="text-destructive">{state.error}</span>}
    </form>
  );
}
