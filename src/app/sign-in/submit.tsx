'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';

export default function Submit() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" className="h-12 w-full rounded-xl text-base" disabled={pending}>{pending ? t('Sending…') : t('Email me a link')}</Button>;
}
