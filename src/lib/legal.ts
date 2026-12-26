import type { T } from './i18n';

/**
 * Who runs this installation, for the privacy notice and the terms. Read from the environment so that each installation
 * names its own owner and nobody's details are in the code. Tax ID and address are only needed once it does business.
 */
export function legalOwner(t: T, env: Record<string, string | undefined> = process.env) {
  const value = (key: string) => env[key]?.trim() || undefined;
  const name = value('LEGAL_NAME'), email = value('LEGAL_EMAIL'), taxId = value('LEGAL_TAX_ID');
  const owner = name && email
    ? [name, taxId && t('tax ID {id}', { id: taxId }), value('LEGAL_ADDRESS'), email].filter(Boolean).join(', ')
    : t('[name and contact email]');
  return { owner, email: email ?? t('[email]') };
}
