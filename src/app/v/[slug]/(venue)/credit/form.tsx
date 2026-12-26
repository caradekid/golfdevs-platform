'use client';

import { Loader2 } from 'lucide-react';
import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { run } from './actions';

export default function Form({ slug, op, submit, primary, children }: { slug: string; op: 'pack' | 'gift' | 'redeem'; submit: string; primary?: boolean; children?: React.ReactNode }) {
  const [state, action, pending] = useActionState(run.bind(null, slug, op), {});
  return (
    <form className="m-0 flex flex-wrap items-center gap-2" action={action}>
      {children}
      <Button type="submit" variant={primary ? 'default' : 'outline'} className="h-11 rounded-xl px-5" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{submit}</Button>
      {state.error && <span className="text-sm text-destructive" role="alert">{state.error}</span>}
    </form>
  );
}
