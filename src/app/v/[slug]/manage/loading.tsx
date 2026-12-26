'use client';

import { useT } from '@/lib/i18n/client';

/** The tabs stay put; only the section shows its skeleton while it loads. */
export default function Loading() {
  const t = useT();
  return (
    <div role="status" className="flex animate-pulse flex-col gap-3">
      <span className="sr-only">{t('Loading…')}</span>
      <div className="h-7 w-1/2 rounded-lg bg-muted" />
      <div className="h-28 rounded-2xl bg-muted" />
      <div className="h-28 rounded-2xl bg-muted" />
    </div>
  );
}
