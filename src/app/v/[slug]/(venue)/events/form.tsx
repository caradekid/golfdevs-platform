'use client';

import { Loader2 } from 'lucide-react';
import { startTransition, useActionState, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { run } from './actions';

type Props = { slug: string; op: 'join' | 'leave'; id: string; label: string; pairs?: boolean; primary?: boolean };

export default function SignupForm({ slug, op, id, label, pairs, primary }: Props) {
  const [state, action, pending] = useActionState(run.bind(null, slug, op, id), {});
  const t = useT();
  const [asking, setAsking] = useState(false);
  const join = op === 'join';
  // The partner’s name is only asked once someone has decided to sign up
  if (pairs && !asking) return <Button type="button" variant={primary ? 'default' : 'outline'} className="h-11 rounded-xl px-5" onClick={() => setAsking(true)}>{label}</Button>;
  return (
    <form className="m-0 flex w-full flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }}>
      {pairs && <input name="partner" placeholder={t('Partner’s name')} aria-label={t('Partner’s name')} required autoFocus className="h-11 min-w-0 flex-1" />}
      <Button type="submit" variant={join && (primary || asking) ? 'default' : 'outline'} className="h-11 rounded-xl px-5" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{label}</Button>
      {state.error && <span className="text-sm text-destructive" role="alert">{state.error}</span>}
    </form>
  );
}
