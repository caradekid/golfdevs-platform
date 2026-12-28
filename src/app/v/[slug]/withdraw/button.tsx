'use client';

import { Loader2 } from 'lucide-react';
import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { confirmWithdrawal } from './actions';

export default function Confirm({ slug, id, label }: { slug: string; id: string; label: string }) {
  const [state, action, pending] = useActionState(confirmWithdrawal.bind(null, slug, id), {});
  return (
    <form className="m-0 flex flex-wrap items-center gap-2" action={action}>
      <Button type="submit" className="h-11 rounded-xl px-5" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{label}</Button>
      {state.error && <span className="text-destructive" role="alert">{state.error}</span>}
    </form>
  );
}
