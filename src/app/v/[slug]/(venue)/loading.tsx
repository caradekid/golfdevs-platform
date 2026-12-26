'use client';

import { useT } from '@/lib/i18n/client';

/** Only the section waits: header and tabs are already there. */
export default function Loading() {
  const t = useT();
  return (
    <div role="status" className="fade-in grid animate-pulse gap-4 sm:grid-cols-2">
      <span className="sr-only">{t('Loading…')}</span>
      <div className="h-28 rounded-2xl bg-muted" />
      <div className="h-28 rounded-2xl bg-muted" />
    </div>
  );
}
