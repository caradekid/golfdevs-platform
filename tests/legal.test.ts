import { describe, expect, it } from 'vitest';
import { translator } from '@/lib/i18n';
import { legalOwner } from '@/lib/legal';

describe('who runs the site', () => {
  it('leaves a gap until name and email are set', () => {
    expect(legalOwner(translator('en'), { LEGAL_NAME: 'Ada' })).toEqual({ owner: '[name and contact email]', email: '[email]' });
  });

  it('adds tax ID and address only when there are any', () => {
    const env = { LEGAL_NAME: 'Ada', LEGAL_EMAIL: 'ada@example.com' };
    expect(legalOwner(translator('es'), env).owner).toBe('Ada, ada@example.com');
    expect(legalOwner(translator('es'), { ...env, LEGAL_TAX_ID: 'X1', LEGAL_ADDRESS: 'Calle 1' }).owner).toBe('Ada, NIF X1, Calle 1, ada@example.com');
  });
});
