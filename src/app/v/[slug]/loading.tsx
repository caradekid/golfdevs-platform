'use client';

import { useT } from '@/lib/i18n/client';

/** While the screen loads, its outline: shows it has responded. */
export default function Loading() {
  const t = useT();
  return (
    <div role="status" className="fade-in mx-auto flex w-full max-w-md animate-pulse flex-col gap-3 px-4 py-6">
      <span className="sr-only">{t('Loading…')}</span>
      <div className="h-7 w-1/2 rounded-lg bg-muted" />
      <div className="h-28 rounded-2xl bg-muted" />
      <div className="h-28 rounded-2xl bg-muted" />
    </div>
  );
}
