import { translator, type Locale } from './i18n';

/** One look for every email: brand, title, text, a details block, a button and a footer. Tables and inline styles, for mail apps. */

export type Mail = {
  /** The venue's name. Without it, the platform's wordmark. */
  venue?: string;
  title: string;
  text?: (string | false | undefined)[];
  /** Facts of the booking or purchase. A row can carry its own link. */
  rows?: { label: string; value: string; link?: { label: string; url: string } }[];
  button?: { label: string; url: string };
  /** Secondary actions, written as words under the button. */
  links?: { label: string; url: string }[];
  /** Small print under the button. */
  note?: string;
};

const lines = (mail: Mail) => (mail.text ?? []).filter((t): t is string => !!t);

const privacyUrl = () => process.env.BETTER_AUTH_URL && `${process.env.BETTER_AUTH_URL}/privacy`;

/** The plain-text version, for apps that show no design (and for the local console). */
export const mailText = (mail: Mail, locale: Locale = 'en') => [
  mail.title,
  lines(mail).join('\n'),
  mail.rows?.map((r) => `${r.label}: ${r.value}${r.link ? `\n${r.link.label}: ${r.link.url}` : ''}`).join('\n'),
  mail.button && `${mail.button.label}: ${mail.button.url}`,
  mail.links?.map((l) => `${l.label}: ${l.url}`).join('\n'),
  mail.note,
  privacyUrl() && `${translator(locale)('Privacy')}: ${privacyUrl()}`,
].filter(Boolean).join('\n\n');

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The same colours as the app (src/app/globals.css)
const blue = '#14315c', mid = '#3b6cb3', ink = '#1b2130', grey = '#626b7c', soft = '#f3f5f8', line = '#e4e7ec';
const font = "font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
// Long addresses and codes break anywhere, so a phone never has to scroll sideways
const wrap = 'word-break:break-word;overflow-wrap:anywhere';
const p = (html: string, style = '') => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:${ink};${style}">${html}</p>`;

const a = (url: string, label: string, color: string) => `<a href="${esc(url)}" style="color:${color};text-decoration:underline">${esc(label)}</a>`;

export function mailHtml(mail: Mail, locale: Locale = 'en') {
  const t = translator(locale);
  const wordmark = `<span style="color:${blue}">golf</span><span style="color:${mid}">devs</span>`;
  const brand = mail.venue ? `<span style="color:${blue}">${esc(mail.venue)}</span>` : wordmark;
  const rows = mail.rows?.length && `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;background:${soft};border-radius:12px">
<tr><td style="padding:6px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed">${mail.rows.map((r, i) => `
<tr><td style="padding:10px 0;${i ? `border-top:1px solid ${line};` : ''}">
<div style="font-size:12px;line-height:1.4;color:${grey}">${esc(r.label)}</div>
<div style="font-size:15px;line-height:1.45;font-weight:600;color:${ink}">${esc(r.value)}</div>${r.link ? `
<div style="font-size:14px;padding-top:2px"><a href="${esc(r.link.url)}" style="color:${blue}">${esc(r.link.label)}</a></div>` : ''}
</td></tr>`).join('')}</table></td></tr></table>`;
  const button = mail.button && `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px">
<tr><td bgcolor="${blue}" style="border-radius:12px"><a href="${esc(mail.button.url)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none">${esc(mail.button.label)}</a></td></tr></table>`;

  const footer = [
    ...(mail.venue ? [esc(t('Sent by {venue}', { venue: mail.venue })), a('https://golfdevs.com', t('Bookings by golfdevs'), grey)] : [esc(t('golfdevs, indoor golf bookings'))]),
    ...(privacyUrl() ? [a(privacyUrl()!, t('Privacy'), grey)] : []),
  ];

  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(mail.title)}</title></head>
<body style="margin:0;padding:0;background:${soft};${font}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${soft}" style="background:${soft};${font}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;table-layout:fixed;${wrap}">
<tr><td style="padding:0 25px 16px;font-size:18px;font-weight:700;letter-spacing:-0.02em">${brand}</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${line};border-radius:16px;padding:28px 24px">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${ink}">${esc(mail.title)}</h1>
${lines(mail).map((t) => p(esc(t))).join('\n')}
${rows || ''}
${button || ''}
${(mail.links ?? []).map((l) => p(a(l.url, l.label, blue), 'margin:14px 0 0;font-size:14px')).join('')}
${mail.note ? p(esc(mail.note), `margin:16px 0 0;font-size:13px;color:${grey}`) : ''}
${mail.button ? p(`${esc(t('Button not working?'))} ${a(mail.button.url, t('Open the link'), grey)}.`, `margin:16px 0 0;padding-top:16px;border-top:1px solid ${line};font-size:12px;color:${grey}`) : ''}
</td></tr>
<tr><td style="padding:16px 25px 0;font-size:12px;line-height:1.7;color:${grey}">${footer.join('<br>')}</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
