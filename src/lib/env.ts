/** What the configuration decides. Read when used, not when the module loads. */
type Env = Record<string, string | undefined>;

export const isLocalUrl = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/** In production payments are only simulated on request: a published test site, never with real money. */
export const simulatedPayments = (env: Env = process.env) => env.NODE_ENV !== 'production' || env.PAGOS_SIMULADOS === 'si';

const testKey = (env: Env) => (/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY ?? '') ? env.STRIPE_SECRET_KEY : undefined);
const liveKey = (env: Env) => (/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? '') ? env.STRIPE_SECRET_KEY : undefined);

/**
 * Real money needs all of it: a live key, PAGOS_REALES=si and a published site that does not simulate payments.
 * Never on your own computer or on a preview deployment, whatever key is there.
 */
export const liveMode = (env: Env = process.env) =>
  Boolean(liveKey(env)) && env.PAGOS_REALES === 'si' && !simulatedPayments(env) && (env.VERCEL_ENV ?? 'production') === 'production'
  && !!env.BETTER_AUTH_URL && URL.canParse(env.BETTER_AUTH_URL) && !isLocalUrl(env.BETTER_AUTH_URL);

/** Stripe test mode counts as fake payment: a published site also needs PAGOS_SIMULADOS=si. */
export const stripeKey = (env: Env = process.env) => (simulatedPayments(env) ? testKey(env) : liveMode(env) ? liveKey(env) : undefined);

type Charging = { payAtVenue: boolean; stripeReady: boolean; stripeAccount: string | null };

/** With real money, a venue only charges online once its own Stripe account can take cards. */
export const onlinePayments = (v: Charging, env: Env = process.env) =>
  simulatedPayments(env) || (liveMode(env) && v.stripeReady && !!v.stripeAccount);

/** What the venue chose, or the only thing possible while it cannot charge online. */
export const paysAtVenue = (v: Charging, env: Env = process.env) => v.payAtVenue || !onlinePayments(v, env);

export const hasMail = (env: Env = process.env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);

/** What stops a published site starting. On your own computer nothing is required. */
export function configProblems(env: Env) {
  const url = env.BETTER_AUTH_URL;
  if (!url || !URL.canParse(url)) return ['BETTER_AUTH_URL is missing: the public address of the site'];
  if (isLocalUrl(url)) return [];
  const problems: string[] = [];
  if (!url.startsWith('https://')) problems.push('BETTER_AUTH_URL must start with https://');
  if ((env.BETTER_AUTH_SECRET?.length ?? 0) < 32) problems.push('BETTER_AUTH_SECRET: at least 32 characters (openssl rand -base64 32)');
  if (!env.DATABASE_URL) problems.push('DATABASE_URL is missing');
  if (env.STRIPE_SECRET_KEY && !testKey(env) && !liveKey(env)) problems.push('STRIPE_SECRET_KEY is not a Stripe secret key');
  if ((liveKey(env) || env.PAGOS_REALES === 'si') && !liveMode(env)) problems.push('Real payments need both a live STRIPE_SECRET_KEY and PAGOS_REALES=si, without PAGOS_SIMULADOS, on the production site');
  if (liveMode(env) && !env.STRIPE_CONNECT_WEBHOOK_SECRET) problems.push('STRIPE_CONNECT_WEBHOOK_SECRET is missing: venues are paid into their own accounts');
  if (stripeKey(env) && !env.STRIPE_WEBHOOK_SECRET) problems.push('STRIPE_WEBHOOK_SECRET is missing: without the Stripe webhook a payment could go unconfirmed');
  if (!hasMail(env)) problems.push('RESEND_API_KEY and MAIL_FROM are missing: without email nobody can sign in');
  return problems;
}
