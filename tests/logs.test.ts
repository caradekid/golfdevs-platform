import { describe, expect, it } from 'vitest';
import { scrub } from '@/lib/logs';

describe('server logs', () => {
  it('keep no email addresses or query values', () => {
    const failed = new Error('Failed query: select 1 where email = $1\nparams: ana@example.com');
    for (const text of [scrub(failed), scrub('Key (email)=(ana@example.com) exists'), scrub({ url: '/x?email=ana%40example.com' })]) {
      expect(text).not.toContain('example.com');
    }
  });
});
