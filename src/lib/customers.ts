/** Saved cards. They live in Stripe; here there is only which Stripe customer each player is. */
import { eq } from 'drizzle-orm';
import { stripeCustomer, stripeLeftover, venue } from '@/db/schema';
import { db } from '@/db/client';
import { withVenue } from '@/db/tenant';
import type { Venue } from './bookings';
import { stripeKey } from './env';
import { stripe, StripeError } from './stripe';

export async function customerFor(v: Venue, userId: string, email: string, account: string | null) {
  const [known] = await withVenue(v.id, (tx) => tx.select().from(stripeCustomer).where(eq(stripeCustomer.userId, userId)));
  if (known && known.account === account) return known.customer;
  // From an account the venue has since disconnected: noted, so that Stripe still forgets it
  if (known?.account) await db.insert(stripeLeftover).values({ customer: known.customer, account: known.account }).onConflictDoNothing();
  const made = await stripe<{ id: string }>('customers', { email }, { account });
  await withVenue(v.id, (tx) => tx.insert(stripeCustomer).values({ venueId: v.id, userId, account, customer: made.id })
    .onConflictDoUpdate({ target: [stripeCustomer.venueId, stripeCustomer.userId], set: { account, customer: made.id } }));
  return made.id;
}

/** True once Stripe no longer has it. */
const forget = (customer: string, account: string | null) =>
  stripe(`customers/${customer}`, undefined, { method: 'DELETE', account }).then(() => true, (error) => {
    if (error instanceof StripeError && error.code === 'resource_missing') return true;
    console.error('stripe: could not delete a customer', error);
    return false;
  });

/** Before deleting an account: Stripe forgets the player and their cards. */
export async function forgetCards(userId: string) {
  for (const v of await db.select().from(venue)) {
    const list = await withVenue(v.id, (tx) => tx.select().from(stripeCustomer).where(eq(stripeCustomer.userId, userId)));
    for (const c of list) {
      // Stripe being down must not stop someone deleting their account: it is noted and tried again each day
      if (!(await forget(c.customer, c.account))) await db.insert(stripeLeftover).values({ customer: c.customer, account: c.account }).onConflictDoNothing();
    }
  }
}

export async function retryForgetCards() {
  if (!stripeKey()) return;
  for (const c of await db.select().from(stripeLeftover)) {
    if (await forget(c.customer, c.account)) await db.delete(stripeLeftover).where(eq(stripeLeftover.customer, c.customer));
  }
}
