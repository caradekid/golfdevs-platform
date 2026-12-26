import { describe, expect, it } from 'vitest';
import { alertMail, alertRecipients, DOING, REASONS, redact } from '@/lib/alerts';
import { MESSAGES, translator } from '@/lib/i18n';

describe('error alerts', () => {
  it('lets no emails, ids, keys or query values out', () => {
    const text = redact('failure for ana.lopez@example.com en /v/x/pay/0b7c1f2e-1111-2222-3333-444455556666?code=SUMMER with "data" and abcdefghijklmnopqrstuvwxyz123456\nparams: secret');
    for (const leak of ['ana', 'example.com', '0b7c1f2e', 'SUMMER', 'data"', 'abcdefghij', 'secret']) expect(text).not.toContain(leak);
    expect(text).toContain('/v/x/pay/');
  });

  it('goes to AVISOS_EMAIL or, failing that, to the platform admins', () => {
    expect(alertRecipients({ AVISOS_EMAIL: 'a@x.es', PLATFORM_ADMINS: 'b@x.es' })).toEqual(['a@x.es']);
    expect(alertRecipients({ PLATFORM_ADMINS: 'b@x.es, c@x.es' })).toEqual(['b@x.es', 'c@x.es']);
    expect(alertRecipients({})).toEqual([]);
  });

  it('explains the failure in the reader’s language', () => {
    const mail = alertMail(translator('es'), 'GET /v/[slug]', 'error: invalid input syntax', new Date('2026-12-25T21:00:00Z'));
    expect(mail.text).toContain('Alguien estaba mirando el calendario de un local y la web no pudo completarlo.');
    expect(mail.note).toContain('invalid input syntax');
    for (const [, sentence] of [...DOING, ...REASONS]) expect(MESSAGES[sentence], sentence).toBeDefined();
  });
});
