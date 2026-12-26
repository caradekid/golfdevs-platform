/** Sends the venue's new sales once the answer has gone out, so nobody waits for another service. */
import { after } from 'next/server';
import { integrations } from '@/integrations';
import { alert } from './alerts';
import type { Venue } from './bookings';
import { sendSales } from './integrations';

export async function sendAll(v: Venue) {
  for (const tool of integrations) await sendSales(v, tool.id).catch((error) => alert('Sending sales', error));
}

export const sendSalesSoon = (v: Venue) => after(() => sendAll(v));
