import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { allowSignInLink } from '@/lib/throttle';

afterAll(() => pool.end());

describe('sign-in links', () => {
  it('asking from one place does not lock the owner out', async () => {
    const email = `lock-${Date.now()}@signin.test`;
    const results = [];
    for (let i = 0; i < 8; i++) results.push(await allowSignInLink(email, `attacker-${email}`));
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await allowSignInLink(email, `owner-${email}`)).toBe(true);
  });
});
