import { afterEach, describe, expect, it, vi } from 'vitest';
import { mailHtml, mailText } from '@/lib/email-template';
import { sendMail } from '@/lib/mail';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('email design', () => {
  const mail = { venue: 'Tee & <Co>', title: 'Booked', rows: [{ label: 'Player', value: '<script>' }], button: { label: 'View', url: 'https://sample.test/x?a=1&b=2' } };

  it('escapes what people type and keeps the link in both versions', () => {
    const html = mailHtml(mail);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<Co>');
    expect(html).not.toContain('>https://');
    expect(html).toContain('href="https://sample.test/x?a=1&#38;b=2"');
    expect(mailText(mail)).toContain('View: https://sample.test/x?a=1&b=2');
  });
});

describe('sending email', () => {
  it('with Resend configured it sends the request, and a failure does not repeat the recipient', async () => {
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('MAIL_FROM', 'bookings@sample.test');
    const calls: [string, RequestInit][] = [];
    let status = 200;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push([url, init]); return new Response('{}', { status }); });
    await sendMail('ana@sample.test', 'Hello', 'Text');
    expect(calls[0][0]).toBe('https://api.resend.com/emails');
    expect(JSON.parse(String(calls[0][1].body))).toMatchObject({ from: '"golfdevs" <bookings@sample.test>', to: 'ana@sample.test', subject: 'Hello', text: 'Text' });
    expect(JSON.parse(String(calls[0][1].body)).html).toContain('Hello');
    await sendMail('ana@sample.test', 'Hello', { venue: 'Tee "<x@bad.test>', title: 'Hi' });
    expect(JSON.parse(String(calls[1][1].body)).from).toBe('"Tee x@bad.test" <bookings@sample.test>');
    status = 422;
    await expect(sendMail('ana@sample.test', 'Hello', 'Text')).rejects.toThrow(/^The email provider responded 422$/);
  });
});
