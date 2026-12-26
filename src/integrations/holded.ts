/** Holded: each sale becomes a sales receipt ("ticket de venta"), which needs no customer. API v2. */
import { type Integration, SendError } from './types';

const base = () => process.env.HOLDED_API_URL || 'https://api.holded.com/api/v2';

async function call(key: string, path: string, body?: unknown) {
  const res = await fetch(`${base()}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  }).catch((error) => { throw new SendError('no_answer', String(error)); });
  if (res.ok) return res.json();
  const detail = `${res.status} ${(await res.text()).slice(0, 300)}`;
  if (res.status === 401 || res.status === 403) throw new SendError('key', detail);
  if (res.status === 402 || res.status === 429) throw new SendError('limit', detail);
  throw new SendError(res.status >= 500 ? 'no_answer' : 'refused', detail);
}

export const holded: Integration = {
  id: 'holded',
  name: 'Holded',
  logo: '/integrations/holded.png',
  keyHelp: 'https://www.holded.com/es/desarrolladores/autenticacion',
  async check(key) {
    await call(key, '/sales-receipts?limit=1');
  },
  async send(key, sale) {
    const made = await call(key, '/sales-receipts', {
      date: sale.day,
      currency: 'EUR',
      notes: `golfdevs ${sale.id}`,
      // Holded adds the VAT on top of the price
      items: [{ name: sale.concept, units: 1, price: (sale.grossCents / (100 + sale.vatPercent)).toFixed(4), taxes: [`s_iva_${sale.vatPercent}`] }],
    }) as { id?: string };
    if (!made.id) throw new SendError('no_answer', 'no id in the answer');
    return made.id;
  },
};
