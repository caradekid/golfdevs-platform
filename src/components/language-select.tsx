'use client';

import { useTransition } from 'react';
import { LANGUAGE_NAMES, LOCALES } from '@/lib/i18n';
import { setLocale } from '@/lib/i18n/actions';
import { useT } from '@/lib/i18n/client';

export default function LanguageSelect({ className = '' }: { className?: string }) {
  const t = useT();
  const [pending, start] = useTransition();
  return (
    <select aria-label={t('Language')} value={t.locale} disabled={pending} onChange={(e) => { const next = e.target.value; start(() => setLocale(next)); }} className={`h-11 w-auto ${className}`}>
      {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</option>)}
    </select>
  );
}
