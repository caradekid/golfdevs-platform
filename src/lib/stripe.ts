/** The little we use of the Stripe API: https://docs.stripe.com/api */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { stripeKey } from './env';

type Params = { [key: string]: string | number | undefined | Params | Params[] | string[] };

/** Stripe wants the data as a form: `line_items[0][price_data][currency]=eur`. */
export function form(params: Params, prefix = '', out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(params)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined) continue;
    if (typeof value === 'object') form(value as Params, name, out);
    else out.append(name, String(value));
  }
  return out;
}

export class StripeError extends Error {
  constructor(status: number, readonly code?: string) {
    // Without Stripe's message: it can repeat customer data and this ends up in the logs
    super(`Stripe responded ${status}${code ? ` (${code})` : ''}`);
  }
}

type Extra = { idempotencyKey?: string; method?: string; account?: string | null };

/** `account`: act inside a venue's own Stripe account instead of the platform's. */
export async function stripe<T>(path: string, params?: Params, { idempotencyKey, account, method = params ? 'POST' : 'GET' }: Extra = {}): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${stripeKey()}`,
      'stripe-version': '2026-12-16.endive',
      ...(params ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      ...(account ? { 'stripe-account': account } : {}),
    },
    body: params && form(params),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json();
  if (!res.ok) throw new StripeError(res.status, body.error?.code);
  return body as T;
}

/** The newer half of the API (accounts), which speaks JSON. */
export async function stripeV2<T>(path: string, json?: unknown): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v2/${path}`, {
    method: json ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${stripeKey()}`,
      'stripe-version': '2026-12-16.endive',
      ...(json ? { 'content-type': 'application/json' } : {}),
    },
    body: json ? JSON.stringify(json) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json();
  const fields = body.error?.invalid_fields?.map((f: { field: string }) => f.field).join(', ');
  if (!res.ok) throw new StripeError(res.status, fields ? `${body.error.code}: ${fields}` : body.error?.code);
  return body as T;
}

/** Checks a webhook was signed by Stripe and is recent. `raw` is the body exactly as received. */
export function signedByStripe(raw: string, header: string, secret: string, now = new Date()) {
  const parts = header.split(',').map((p) => p.split('='));
  const time = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!secret || !Number.isFinite(time) || Math.abs(now.getTime() / 1000 - time) > 300) return false;
  const good = Buffer.from(createHmac('sha256', secret).update(`${time}.${raw}`).digest('hex'));
  return parts.some(([k, v]) => k === 'v1' && v?.length === good.length && timingSafeEqual(good, Buffer.from(v)));
}
