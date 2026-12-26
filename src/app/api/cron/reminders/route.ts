import { db } from '@/db/client';
import { venue } from '@/db/schema';
import { alert } from '@/lib/alerts';
import { cleanUp } from '@/lib/cleanup';
import { retryForgetCards } from '@/lib/customers';
import { sendReminders } from '@/lib/reminders';
import { sendAll } from '@/lib/send-sales';

export const maxDuration = 60;

/** Called by Vercel once a day, with CRON_SECRET. Without that variable nobody can run it. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Not allowed', { status: 401 });
  await cleanUp();
  await retryForgetCards();
  const result = await sendReminders();
  if (result.failed) await alert('Booking reminders', new Error(`${result.failed} could not be sent`));
  // And what is still waiting to go to each venue's tools
  for (const v of await db.select().from(venue)) await sendAll(v);
  return Response.json(result);
}
