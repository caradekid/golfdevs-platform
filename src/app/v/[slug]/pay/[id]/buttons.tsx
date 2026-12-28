'use client';

import { Loader2 } from 'lucide-react';
import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { pay } from './actions';

type Props = { slug: string; id: string; label: string; code?: string; useCredit?: boolean; addons?: string[]; expected?: number; stripe?: boolean; test?: boolean };

export default function PayButtons({ slug, id, label, stripe, test, ...order }: Props) {
  const t = useT();
  const [ok, payOk, paying] = useActionState(pay.bind(null, slug, id, 'ok', order), {});
  const [bad, payBad, failing] = useActionState(pay.bind(null, slug, id, 'rejected', order), {});
  const error = bad.error ?? ok.error;
  return (
    <div className="flex flex-col gap-1">
      <form action={payOk}><Button type="submit" className="h-12 w-full rounded-xl text-base" disabled={paying || failing}>{paying && <Loader2 aria-hidden className="animate-spin" />}{label}</Button></form>
      {error && <p className="m-0 text-sm text-destructive" role="alert">{error}</p>}
      {test && (
        <details className="text-center text-xs text-muted-foreground">
          <summary className="cursor-pointer py-2">{t('Test payment: no money is charged')}</summary>
          {stripe && <p className="m-0">{t('On the next screen use card 4242 4242 4242 4242, a future date and any CVC.')}</p>}
          {!stripe && order.expected !== 0 && (
            <form action={payBad}><Button type="submit" variant="outline" size="sm" disabled={paying || failing}>{t('Simulate declined card')}</Button></form>
          )}
        </details>
      )}
    </div>
  );
}
