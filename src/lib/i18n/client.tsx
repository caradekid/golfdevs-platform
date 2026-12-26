'use client';

import { createContext, useContext, useMemo } from 'react';
import { translator, type Locale } from '.';

const Context = createContext<Locale>('en');

export const LocaleProvider = ({ locale, children }: { locale: Locale; children: React.ReactNode }) => <Context value={locale}>{children}</Context>;

export function useT() {
  const locale = useContext(Context);
  return useMemo(() => translator(locale), [locale]);
}
