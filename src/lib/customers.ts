/** Saved cards. They live in Stripe; here there is only which Stripe customer each player is. */
import { eq } from 'drizzle-orm';
import { stripeCustomer, venue } from '@/db/schema';
import { db } from '@/db/client';
import { withVenue } from '@/db/tenant';
import type { Venue } from './bookings';
import { stripe } from './stripe';

export async function customerFor(v: Venue, userId: string, email: string, account: string | null) {
  const [known] = await withVenue(v.id, (tx) => tx.select().from(stripeCustomer).where(eq(stripeCustomer.userId, userId)));
  if (known && known.account === account) return known.customer;
  const made = await stripe<{ id: string }>('customers', { email }, { account });
  await withVenue(v.id, (tx) => tx.insert(stripeCustomer).values({ venueId: v.id, userId, account, customer: made.id })
    .onConflictDoUpdate({ target: [stripeCustomer.venueId, stripeCustomer.userId], set: { account, customer: made.id } }));
  return made.id;
}

/** Before deleting an account: Stripe forgets the player and their cards. */
export async function forgetCards(userId: string) {
  for (const v of await db.select().from(venue)) {
    const list = await withVenue(v.id, (tx) => tx.select().from(stripeCustomer).where(eq(stripeCustomer.userId, userId)));
    for (const c of list) {
      // Stripe being down must not stop someone deleting their account
      await stripe(`customers/${c.customer}`, undefined, { method: 'DELETE', account: c.account })
        .catch((error) => console.error('stripe: could not delete a customer', error));
    }
  }
}
