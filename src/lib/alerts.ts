/** Emails an alert when something fails on the server. No customer data: the alert leaves the site. */
import type { Mail } from './email-template';
import { INTL, translator, type T } from './i18n';
import { sendMail } from './mail';
import { localeOf } from './notify';
import { allow } from './throttle';

/** Who gets alerts: AVISOS_EMAIL or, failing that, the platform admins. */
export const alertRecipients = (env: Record<string, string | undefined> = process.env) =>
  (env.AVISOS_EMAIL || env.PLATFORM_ADMINS || '').split(',').map((e) => e.trim()).filter(Boolean);

/** Strips emails, ids, keys and query values. A payment link is a key. */
export const redact = (text: string) => text
  .split(/\n?params:/)[0]
  .replace(/[^\s@"'(<]+@[^\s@"')>]+/g, '‹email›')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '‹id›')
  .replace(/\?[^\s"']+/g, '?‹…›')
  .replace(/"[^"]*"/g, '"‹…›"')
  .replace(/[A-Za-z0-9_-]{24,}/g, '‹…›')
  .slice(0, 500);

function describe(error: unknown) {
  if (!(error instanceof Error)) return redact(String(error));
  // The failing query carries data; the reason, in `cause`, is usually enough
  const cause = error.cause instanceof Error ? error.cause : error;
  return redact(`${cause.name}: ${cause.message}`);
}

/** What the person was doing, from the route or the name given to the alert. The first match wins. */
export const DOING: [RegExp, string][] = [
  [/refunds/i, 'refunding a payment'],
  [/stripe|\/pay\//i, 'paying'],
  [/assistant|\/mcp/i, 'using an assistant'],
  [/\/manage/, 'managing a venue'],
  [/\/my-bookings/, 'looking at their bookings'],
  [/\/events/, 'looking at events'],
  [/\/members/, 'looking at subscriptions'],
  [/\/credit/, 'buying or using credit'],
  [/sign-in|\/auth/, 'signing in'],
  [/new-venue/, 'adding a venue'],
  [/\/account/, 'looking at their account'],
  [/\/calendar/, 'adding a booking to their calendar'],
  [/\/v\/\[slug\]$/, 'looking at a venue’s calendar'],
  [/ \/$/, 'opening the home page'],
];

export const REASONS: [RegExp, string][] = [
  [/email provider/i, 'The email service rejected a message.'],
  [/stripe|amount charged/i, 'The payment service (Stripe) gave a problem.'],
  [/ECONN|connect|terminat/i, 'The database did not respond.'],
  [/timeout/i, 'A service took too long to answer.'],
];

/** The alert in plain words; the technical line goes last, for whoever fixes it. */
export function alertMail(t: T, place: string, what: string, at = new Date()): Mail {
  const doing = DOING.find(([pattern]) => pattern.test(place))?.[1] ?? 'using the site';
  const reason = REASONS.find(([pattern]) => pattern.test(`${place} ${what}`))?.[1] ?? 'The site received something it did not expect.';
  return {
    title: t('Something failed on golfdevs'),
    text: [
      t('Someone was {doing}, and the site could not finish it.', { doing: t(doing) }),
      t(reason),
      /stripe|refunds|amount/i.test(place)
        ? t('Money is involved: check that payment in Stripe.')
        : t('If it only happens once, there is nothing to do. If it repeats, forward this email to whoever looks after the site.'),
    ],
    rows: [{ label: t('When'), value: at.toLocaleString(INTL[t.locale], { timeZone: 'Europe/Madrid', dateStyle: 'long', timeStyle: 'short' }) }],
    note: t('Technical detail: {detail}', { detail: `${place} · ${what}` }),
  };
}

/** Tracked here if the database is down, to avoid an email per visit. */
const sent = new Map<string, number>();
const inMemory = (key: string, now = Date.now()) => {
  if (now - (sent.get(key) ?? 0) < 600_000) return false;
  sent.set(key, now);
  return true;
};

/** The same failure alerts once every 10 minutes, and no more than 5 in total. Never throws. */
export async function alert(where: string, error: unknown) {
  try {
    const to = alertRecipients();
    if (!to.length) return;
    const what = describe(error);
    const place = redact(where);
    const key = `alert:${place}:${what}`;
    const fits = await allow(key, 1).then(async (first) => first && allow('alert:total', 5)).catch(() => inMemory('total'));
    if (!fits) return;
    for (const email of to) {
      // The database may be what failed: then, in English
      const t = translator(await localeOf(email).catch(() => 'en' as const));
      const mail = alertMail(t, place, what);
      await sendMail(email, mail.title, mail, t.locale);
    }
  } catch (failure) {
    console.error('Could not send the error alert', failure);
  }
}
