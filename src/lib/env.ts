/** What the configuration decides. Read when used, not when the module loads. */
type Env = Record<string, string | undefined>;

export const isLocalUrl = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/** In production payments are only simulated on request: a published test site, never with real money. */
export const simulatedPayments = (env: Env = process.env) => env.NODE_ENV !== 'production' || env.PAGOS_SIMULADOS === 'si';

/** Test keys only: with a live one Stripe is not used (and the published site will not start). */
const testKey = (env: Env) => (/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY ?? '') ? env.STRIPE_SECRET_KEY : undefined);

/** Stripe test mode counts as fake payment: a published site also needs PAGOS_SIMULADOS=si. */
export const stripeKey = (env: Env = process.env) => (simulatedPayments(env) ? testKey(env) : undefined);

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
  if (env.STRIPE_SECRET_KEY && !testKey(env)) problems.push('STRIPE_SECRET_KEY: test keys only for now (sk_test_…)');
  if (stripeKey(env) && !env.STRIPE_WEBHOOK_SECRET) problems.push('STRIPE_WEBHOOK_SECRET is missing: without the Stripe webhook a payment could go unconfirmed');
  if (!hasMail(env)) problems.push('RESEND_API_KEY and MAIL_FROM are missing: without email nobody can sign in');
  return problems;
}
