import '../scripts/env';
import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, credit, creditEntry, creditPack, membership, membershipPlan, moneyEntry, payment, user, venue } from '@/db/schema';
import type { Venue } from '@/lib/bookings';
import { buyGift, buyPack, giftsBought, redeem, wallet } from '@/lib/credit';
import { buyMembership, myMembership } from '@/lib/membership';
import { settle } from '@/lib/payments';
import { withdraw, withdrawable } from '@/lib/withdrawal';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
let v: Venue;
const day = 86_400_000;
const now = new Date();

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-withdrawal'));
  if (old) {
    for (const table of [creditEntry, credit, creditPack, auditLog, moneyEntry, payment, membership, membershipPlan]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@withdrawal.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-withdrawal', name: 'W', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  for (const id of ['wd-ana', 'wd-ben']) await a().insert(user).values({ id, name: id, email: `${id}@withdrawal.test` });
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

const bought = async (made: { paymentId: string }, at = now) => { await settle(v, made.paymentId, at); return made.paymentId; };
const state = async (id: string) => (await a().select().from(payment).where(eq(payment.id, id)))[0];

describe('withdrawing from an online purchase', () => {
  it('refunds the unused part of a pack, and only to its buyer and within 14 days', async () => {
    const [pack] = await a().insert(creditPack).values({ venueId: v.id, name: 'Ten', priceCents: 9000, creditCents: 10000, validDays: 90 }).returning();
    const id = await bought(await buyPack(v, 'wd-ana', pack.id));
    const [{ creditId }] = await a().select().from(payment).where(eq(payment.id, id));
    await a().insert(creditEntry).values({ venueId: v.id, creditId: creditId!, deltaCents: -4000 });

    await expect(withdraw(v, 'wd-ben', id)).rejects.toThrow('can no longer');
    expect(await withdrawable(v, 'wd-ana', new Date(now.getTime() + 16 * day))).toEqual([]);
    expect((await withdrawable(v, 'wd-ana', new Date(now.getTime() + 14 * day)))[0].refundCents).toBe(5400);

    // The acknowledgement names what was bought, not who bought it
    expect(await withdraw(v, 'wd-ana', id)).toMatchObject({ name: 'Ten', buyer: { name: 'wd-ana' } });
    expect(await state(id)).toMatchObject({ status: 'refunded', refundedCents: 5400 });
    expect(await wallet(v, 'wd-ana')).toEqual([]);
    await expect(withdraw(v, 'wd-ana', id)).rejects.toThrow('can no longer');
  });

  it('a withdrawn gift card cannot be redeemed', async () => {
    const gift = await buyGift(v, 'wd-ana', 5000);
    const id = await bought(gift);
    await withdraw(v, 'wd-ana', id);
    expect((await state(id)).refundedCents).toBe(5000);
    await expect(redeem(v, 'wd-ben', gift.code)).rejects.toThrow('not valid');
    expect(await giftsBought(v, 'wd-ana')).toEqual([]);
  });

  it('ends a subscription at once and refunds the days not gone by', async () => {
    const [plan] = await a().insert(membershipPlan).values({ venueId: v.id, name: 'Monthly', priceCents: 3000 }).returning();
    const made = await buyMembership(v, 'wd-ana', plan.id);
    const id = await bought(made);
    const [found] = await withdrawable(v, 'wd-ana', new Date(now.getTime() + 10 * day));
    expect(found.refundCents).toBeGreaterThan(1900);
    expect(found.refundCents).toBeLessThan(2100);
    await withdraw(v, 'wd-ana', id);
    expect(await myMembership(v, 'wd-ana')).toBeNull();
    expect((await state(id)).status).toBe('refunded');
  });
});
