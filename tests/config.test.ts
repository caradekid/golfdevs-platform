import '../scripts/env';
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { configProblems, simulatedPayments } from '@/lib/env';
import { unsafeDbUser } from '@/lib/startup';

afterAll(() => pool.end());

const ok = { BETTER_AUTH_URL: 'https://bookings.example', BETTER_AUTH_SECRET: 'x'.repeat(32), DATABASE_URL: 'postgres://a', RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.example' };

describe('starting a published site', () => {
  it('with everything set there are no complaints, and locally nothing is required', () => {
    expect(configProblems(ok)).toEqual([]);
    expect(configProblems({ BETTER_AUTH_URL: 'http://localhost:3000' })).toEqual([]);
  });

  it('without https, a secret or email it does not start', () => {
    expect(configProblems({ ...ok, BETTER_AUTH_URL: 'http://bookings.example' })[0]).toMatch(/https/);
    expect(configProblems({ ...ok, BETTER_AUTH_SECRET: 'short' })[0]).toMatch(/SECRET/);
    expect(configProblems({ ...ok, MAIL_FROM: undefined })[0]).toMatch(/email/);
  });

  it('in production payments are not simulated unless asked', () => {
    expect(simulatedPayments({ NODE_ENV: 'production' })).toBe(false);
    expect(simulatedPayments({ NODE_ENV: 'production', PAGOS_SIMULADOS: 'si' })).toBe(true);
  });

  it('the application user cannot bypass isolation', async () => {
    expect(await unsafeDbUser()).toBe(false);
  });
});
