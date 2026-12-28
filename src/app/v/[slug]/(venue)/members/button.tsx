'use client';

import { Loader2 } from 'lucide-react';
import { useActionState } from 'react';
import { Button as Base } from '@/components/ui/button';
import { run } from './actions';

type Props = { slug: string; op: 'join' | 'leave' | 'stay' | 'card'; id: string; label: string; primary?: boolean };

export default function Button({ slug, op, id, label, primary = true }: Props) {
  const [state, action, pending] = useActionState(run.bind(null, slug, op, id), {});
  return (
    <form className="m-0 flex flex-wrap items-center gap-2" action={action}>
      <Base type="submit" variant={primary ? 'default' : 'outline'} className="h-11 rounded-xl px-5" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{label}</Base>
      {state.error && <span className="text-sm text-destructive" role="alert">{state.error}</span>}
    </form>
  );
}
