'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';

export default function Copy({ text, label, secondary }: { text: string; label?: string; secondary?: boolean }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = () => navigator.clipboard.writeText(text).then(() => setState('done'), () => setState('failed'));
  return (
    <>
      <Button type="button" variant={secondary ? 'outline' : 'default'} onClick={copy} className="h-12 w-full rounded-xl text-base">{state === 'done' ? t('Copied') : label ?? t('Copy address')}</Button>
      <span aria-live="polite" className="text-sm text-muted-foreground">{state === 'failed' ? t('Could not copy: select it by hand.') : ''}</span>
    </>
  );
}
