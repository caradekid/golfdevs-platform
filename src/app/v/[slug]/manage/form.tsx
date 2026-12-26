'use client';

import { Loader2 } from 'lucide-react';
import { startTransition, useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { run } from './actions';

type Props = { slug: string; op: string; submit: string; primary?: boolean; danger?: boolean; className?: string; children?: React.ReactNode };

export default function ActionForm({ slug, op, submit, primary = true, danger, className = 'row', children }: Props) {
  const t = useT();
  const [state, action, pending] = useActionState(run.bind(null, slug, op), {});
  return (
    // onSubmit instead of action, so the form is not cleared if there is an error. "post" so that a click before the
    // page is ready never puts what was typed (a key, an email) in the address
    <form method="post" className={className} onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }}>
      {children}
      <Button type="submit" variant={danger ? 'destructive' : primary ? 'default' : 'outline'} className="h-10 rounded-xl px-4" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{submit}</Button>
      {state.error && <span className="error" role="alert">{state.error}</span>}
      {state.ok && !pending && <span role="status">{state.message ?? t('Saved')}</span>}
    </form>
  );
}
