/** Four languages. The English sentence is the key; a sentence without translation shows in English. */
import { account } from './messages/account';
import { emails } from './messages/emails';
import { errors } from './messages/errors';
import { history } from './messages/history';
import { manage } from './messages/manage';
import { player } from './messages/player';

export const LOCALES = ['en', 'es', 'ca', 'gl'] as const;
export type Locale = (typeof LOCALES)[number];
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', es: 'Español', ca: 'Català', gl: 'Galego' };
export const COOKIE = 'locale';

/** English → [Spanish, Catalan, Galician]. */
export type Messages = Record<string, readonly [es: string, ca: string, gl: string]>;
export const MESSAGES: Messages = { ...account, ...player, ...manage, ...errors, ...emails, ...history };

/** For dates and money. */
export const INTL: Record<Locale, string> = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES', gl: 'gl-ES' };

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

/** The person's choice or, failing that, the first of their browser's languages that we have. */
export function pickLocale(choice: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  if (isLocale(choice)) return choice;
  for (const part of (acceptLanguage ?? '').split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (isLocale(code)) return code;
  }
  return 'en';
}

export type Vars = Record<string, string | number>;
export type T = ((english: string, vars?: Vars) => string) & { locale: Locale };

export function translator(locale: Locale): T {
  const column = LOCALES.indexOf(locale) - 1;
  const t = (english: string, vars?: Vars) => {
    const text = (column >= 0 && MESSAGES[english]?.[column]) || english;
    return vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all)) : text;
  };
  return Object.assign(t, { locale });
}
