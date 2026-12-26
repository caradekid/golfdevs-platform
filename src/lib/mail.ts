import { mailHtml, mailText, type Mail } from './email-template';
import { hasMail } from './env';
import type { Locale } from './i18n';

/** Who the inbox shows: the venue, at the platform's address. */
function sender(venue?: string) {
  const address = process.env.MAIL_FROM!.match(/<([^>]+)>/)?.[1] ?? process.env.MAIL_FROM!.trim();
  const name = venue?.replace(/["<>\\\r\n]/g, '').trim() || 'golfdevs';
  return `"${name}" <${address}>`;
}

/** With Resend configured, email is really sent. Without it, locally, it shows in the server console. */
export async function sendMail(to: string, subject: string, content: Mail | string, locale: Locale = 'en') {
  // Stand-ins for someone without an address, or a deleted account
  if (to.endsWith('.invalid')) return;
  // A plain string (error alerts) gets the same design, with the subject as its title
  const mail = typeof content === 'string' ? { title: subject, text: content.split('\n') } : content;
  const body = typeof content === 'string' ? content : mailText(content, locale);
  if (!hasMail()) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email sending is not configured');
    console.log(`\n--- Email to ${to} ---\n${subject}\n${body}\n---\n`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: sender(mail.venue), to, subject, text: body, html: mailHtml(mail, locale) }),
    signal: AbortSignal.timeout(10_000),
  });
  // The error does not repeat the recipient: it ends up in the server logs
  if (!res.ok) throw new Error(`The email provider responded ${res.status}`);
}
