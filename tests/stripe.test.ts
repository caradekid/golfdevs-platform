import { createHmac } from 'node:crypto';
import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, credit, creditEntry, membership, membershipPlan, moneyEntry, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { book, cancel, type Venue } from '@/lib/bookings';
import { alert } from '@/lib/alerts';
import { finishCardChange, startCardChange } from '@/lib/card';
import { disconnectStripe } from '@/lib/connect';
import { completeCheckout, payOnSite, returnFromStripe, startCheckout, syncRefunds } from '@/lib/checkout';
import { buyMembership, myMembership, setLeaving } from '@/lib/membership';
import { subscriptionEvent } from '@/lib/renewals';
import { configProblems, liveMode, onlinePayments, paysAtVenue, stripeKey } from '@/lib/env';
import { form, signedByStripe } from '@/lib/stripe';

vi.mock('@/lib/alerts', () => ({ alert: vi.fn() }));

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date();
const day = new Date(now.getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
let v: Venue;
let sim: string;

// A fake Stripe: records what it is asked and answers just enough
const calls: { path: string; method: string; body: URLSearchParams; key?: string; account?: string }[] = [];
const sessions = new Map<string, Record<string, unknown>>();
let made = 0;
let cardAt: string | undefined;
let openInvoices: unknown[] = [];
function fakeStripe(url: string | URL, init: RequestInit) {
  const path = String(url).replace('https://api.stripe.com/v1/', '');
  const body = (init.body ?? new URLSearchParams()) as URLSearchParams;
  calls.push({ path, method: init.method!, account: (init.headers as Record<string, string>)['stripe-account'], body, key: (init.headers as Record<string, string>)['idempotency-key'] });
  let answer: unknown = {};
  if (path === 'customers') answer = { id: 'cus_test_ana' };
  else if (path.startsWith('invoice_payments')) answer = { data: [{ payment: { payment_intent: `pi_${/invoice=([^&]+)/.exec(path)![1]}` } }] };
  else if (path.startsWith('invoices?')) answer = { data: openInvoices };
  else if (path.startsWith('subscriptions/')) {
    const at = body.get('metadata[card_at]');
    if (at) cardAt = at;
    answer = { metadata: { venue: 'test-stripe', card_at: cardAt }, customer: 'cus_test_ana' };
  }
  else if (path === 'checkout/sessions') {
    const id = `cs_test_${++made}`;
    const metadata = Object.fromEntries([...body].filter(([k]) => k.startsWith('metadata[')).map(([k, x]) => [k.slice(9, -1), x]));
    sessions.set(id, { id, created: made, mode: body.get('mode'), url: `https://checkout.stripe.com/${id}`, status: 'open', payment_status: 'unpaid', payment_intent: null, metadata,
      amount_total: Number(body.get('line_items[0][price_data][unit_amount]')) });
    // Stripe needs no amount to take a card for later
    if (body.get('mode') === 'setup') delete sessions.get(id)!.amount_total;
    answer = sessions.get(id);
  } else if (/^checkout\/sessions\/[^/]+$/.test(path.split('?')[0])) answer = sessions.get(path.split('?')[0].split('/')[2]);
  return Promise.resolve(answer ? Response.json(answer) : Response.json({ error: { code: 'resource_missing' } }, { status: 404 }));
}
const pays = (id: string) => Object.assign(sessions.get(id)!, { status: 'complete', payment_status: 'paid', payment_intent: `pi_${id}` });
const refunds = () => calls.filter((c) => c.path === 'refunds');

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-stripe'));
  if (old) {
    for (const table of [creditEntry, credit, auditLog, moneyEntry, payment, membership, membershipPlan, booking, venueMember, openingHours, priceRule, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@stripe.test'));
}

beforeAll(async () => {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fake');
  vi.stubGlobal('fetch', fakeStripe);
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-stripe', name: 'Stripe', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 20 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1320 })));
  await a().insert(user).values({ id: 'st-ana', name: 'Ana', email: 'ana@stripe.test' });
});
beforeEach(() => { calls.length = 0; });
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const hold = (startMin: number) => book(v, 'st-ana', { resourceId: sim, day, startMin, slots: 1, players: 1 });
const state = async (id: string) => (await a().select().from(payment).where(eq(payment.id, id)))[0];

describe('charging with Stripe', () => {
  it('charges what the server says, holds the slot and on payment confirms it only once', async () => {
    const { paymentId, id } = await hold(600);
    expect(await startCheckout(v, paymentId!, {}, 2000)).toMatch(/checkout\.stripe\.com/);
    const sent = calls[0].body;
    expect([sent.get('line_items[0][price_data][unit_amount]'), sent.get('allowed_payment_method_types[0]')]).toEqual(['2000', 'card']);
    const [held] = await a().select().from(booking).where(eq(booking.id, id));
    expect(held.holdExpiresAt!.getTime()).toBeGreaterThan(now.getTime() + 30 * 60_000);

    const session = `cs_test_${made}`;
    expect((await completeCheckout(session)).result).toBe('unpaid');
    pays(session);
    expect((await completeCheckout(session)).result).toBe('paid');
    expect((await completeCheckout(session)).result).toBe('already');
    expect(await state(paymentId!)).toMatchObject({ status: 'paid', stripeIntent: `pi_${session}` });
    expect(refunds()).toHaveLength(0);

    // On cancellation, what is recorded as refunded is refunded in Stripe, and only once
    await cancel(v, 'st-ana', id);
    await syncRefunds(v);
    await syncRefunds(v);
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0].body.get('amount')).toBe('2000');
    expect((await state(paymentId!)).stripeRefundedCents).toBe(2000);
  });

  it("the webhook and the player's return at once confirm once and refund nothing", async () => {
    const { paymentId } = await hold(840);
    await startCheckout(v, paymentId!, {}, 2000);
    const session = `cs_test_${made}`;
    pays(session);
    const results = await Promise.all([completeCheckout(session), completeCheckout(session)]);
    expect(results.map((r) => r.result).sort()).toEqual(['already', 'paid']);
    expect(refunds()).toHaveLength(0);
  });

  it('if the slot is gone when the payment arrives, it refunds the money', async () => {
    const { paymentId, id } = await hold(660);
    await startCheckout(v, paymentId!, {}, 2000);
    const session = `cs_test_${made}`;
    await cancel(v, 'st-ana', id);
    pays(session);
    expect((await completeCheckout(session)).result).toBe('refunded');
    expect(refunds()[0]).toMatchObject({ key: `all-pi_${session}` });
  });

  it('offers to save the card only to its owner, signed in', async () => {
    const { paymentId } = await hold(1260);
    const page = () => calls.filter((c) => c.path === 'checkout/sessions').at(-1)!.body;
    // Anyone with the link can pay: without the owner signed in there are no saved cards
    await startCheckout(v, paymentId!, { userId: 'someone-else' }, 2000);
    expect([page().get('customer'), page().get('customer_email')]).toEqual([null, null]);
    await startCheckout(v, paymentId!, { userId: 'st-ana' }, 2000);
    await startCheckout(v, paymentId!, { userId: 'st-ana' }, 2000);
    expect([page().get('customer'), page().get('customer_email'), page().get('saved_payment_method_options[payment_method_save]')])
      .toEqual(['cus_test_ana', null, 'enabled']);
    expect(calls.filter((c) => c.path === 'customers')).toHaveLength(1);
  });

  it('opening another payment page closes the previous one', async () => {
    const { paymentId } = await hold(720);
    await startCheckout(v, paymentId!, {}, 2000);
    const first = `cs_test_${made}`;
    await startCheckout(v, paymentId!, {}, 2000);
    expect(calls.map((c) => c.path)).toContain(`checkout/sessions/${first}/expire`);
  });

  it('does not go on if the total is no longer what the player saw', async () => {
    const { paymentId } = await hold(780);
    await expect(startCheckout(v, paymentId!, {}, 1)).rejects.toThrow('The total has changed');
    expect(calls).toHaveLength(0);
  });

  it('two payments at once with credit for one leave the other unpaid', async () => {
    const [{ id: creditId }] = await a().insert(credit).values({
      venueId: v.id, kind: 'pack', name: 'Pack', buyerId: 'st-ana', ownerId: 'st-ana', valueCents: 2000, validDays: 30,
      activatedAt: now, expiresAt: new Date(now.getTime() + 30 * 86_400_000),
    }).returning({ id: credit.id });
    await a().insert(creditEntry).values({ venueId: v.id, creditId, deltaCents: 2000 });
    const [first, second] = [await hold(1020), await hold(1080)];
    // A made-up request can leave out what it expects to pay
    const results = await Promise.allSettled([first, second].map((b) => payOnSite(v, b.paymentId!, { useCredit: true, userId: 'st-ana' }, undefined)));
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect([(await state(first.paymentId!)).status, (await state(second.paymentId!)).status].sort()).toEqual(['paid', 'pending']);
  });
});

describe('subscriptions with Stripe', () => {
  it('saves the card with the first month and records each month Stripe charges, once', async () => {
    const [plan] = await a().insert(membershipPlan).values({ venueId: v.id, name: 'Club', priceCents: 3000 }).returning();
    const { paymentId, id } = await buyMembership(v, 'st-ana', plan.id);
    await startCheckout(v, paymentId, {}, undefined);
    const sent = calls[0].body;
    expect([sent.get('mode'), sent.get('line_items[0][price_data][recurring][interval]')]).toEqual(['subscription', 'month']);

    const session = `cs_test_${made}`;
    Object.assign(sessions.get(session)!, { status: 'complete', payment_status: 'paid', subscription: 'sub_1', invoice: 'in_1' });
    expect((await completeCheckout(session)).result).toBe('paid');
    expect((await completeCheckout(session)).result).toBe('already');
    expect(await state(paymentId)).toMatchObject({ status: 'paid', stripeIntent: 'pi_in_1' });

    // A month later nothing is assumed: the fee appears when Stripe has charged it
    const later = new Date(Date.now() + 32 * 86_400_000);
    expect((await myMembership(v, 'st-ana', later))!.fees).toHaveLength(1);
    const invoice = (type: string) => ({ type, data: { object: {
      id: 'in_2', billing_reason: 'subscription_cycle', amount_paid: 3000, hosted_invoice_url: null,
      parent: { subscription_details: { subscription: 'sub_1' } },
      lines: { data: [{ period: { start: Math.floor(Date.now() / 1000) + 30 * 86_400 } }] },
    } } });
    await subscriptionEvent(invoice('invoice.paid'));
    await subscriptionEvent(invoice('invoice.paid'));
    const { fees } = (await myMembership(v, 'st-ana', later))!;
    expect(fees.map((f) => [f.status, f.stripeIntent])).toEqual([['paid', 'pi_in_2'], ['paid', 'pi_in_1']]);

    await setLeaving(v, 'st-ana', true);
    expect(calls.at(-1)).toMatchObject({ path: 'subscriptions/sub_1' });
    expect(calls.at(-1)!.body.get('cancel_at_period_end')).toBe('true');

    await subscriptionEvent({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } });
    const [ended] = await a().select().from(membership).where(eq(membership.id, id));
    expect(ended.endsAt!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('if the sign-up can no longer be delivered, refunds it and stops the card being charged', async () => {
    const [plan] = await a().insert(membershipPlan).values({ venueId: v.id, name: 'Off', priceCents: 2000 }).returning();
    const first = await buyMembership(v, 'st-ana', plan.id);
    await startCheckout(v, first.paymentId, {}, undefined);
    const session = `cs_test_${made}`;
    await buyMembership(v, 'st-ana', plan.id); // starting again voids the first attempt
    Object.assign(sessions.get(session)!, { status: 'complete', payment_status: 'paid', subscription: 'sub_2', invoice: 'in_9' });
    expect((await completeCheckout(session)).result).toBe('refunded');
    expect(calls.find((c) => c.method === 'DELETE')).toMatchObject({ path: 'subscriptions/sub_2' });
    expect(refunds()[0]).toMatchObject({ key: 'all-pi_in_9' });
  });
});

describe('a venue with its own Stripe account', () => {
  it('charges and refunds there, and no other account can confirm its payments', async () => {
    const own = { ...v, stripeAccount: 'acct_club', stripeReady: true };
    await a().update(venue).set({ stripeAccount: 'acct_club', stripeReady: true }).where(eq(venue.id, v.id));
    const { paymentId, id } = await hold(900);
    await startCheckout(own, paymentId!, {}, 2000);
    expect(calls[0].account).toBe('acct_club');
    const session = `cs_test_${made}`;
    pays(session);
    expect((await completeCheckout(session, new Date(), 'acct_other')).result).toBe('unpaid');
    expect((await completeCheckout(session, new Date(), 'acct_club')).result).toBe('paid');
    await cancel(own, 'st-ana', id);
    await syncRefunds(own);
    expect(refunds()[0].account).toBe('acct_club');
  });

  it('raises no alert for a made-up payment link', async () => {
    expect(await returnFromStripe(v, '00000000-0000-0000-0000-000000000000', 'cs_test_1')).toBeUndefined();
    const { paymentId } = await hold(960);
    expect(await returnFromStripe(v, paymentId!, 'cs_test_made_up')).toBeUndefined();
    expect(alert).not.toHaveBeenCalled();
  });
});

describe('changing the card and disconnecting the account', () => {
  it('the subscriber changes the card; only they, and only once typed', async () => {
    await a().delete(membership).where(eq(membership.venueId, v.id));
    const [plan] = await a().insert(membershipPlan).values({ venueId: v.id, name: 'Card', priceCents: 1000 }).returning();
    const { id } = await buyMembership(v, 'st-ana', plan.id);
    await a().update(membership).set({ status: 'active', startedAt: new Date(), stripeSubscription: 'sub_card' }).where(eq(membership.id, id));

    await startCardChange(v, 'st-ana');
    expect([calls.at(-1)!.body.get('mode'), calls.at(-1)!.body.get('customer')]).toEqual(['setup', 'cus_test_ana']);
    const session = `cs_test_${made}`;
    expect(await finishCardChange(v, session, { userId: 'st-ana' })).toBe(false);
    Object.assign(sessions.get(session)!, { status: 'complete', setup_intent: { payment_method: 'pm_new' } });
    expect(await finishCardChange(v, session, { userId: 'someone-else' })).toBe(false);
    expect(await finishCardChange(v, session, { userId: 'st-ana' })).toBe(true);
    expect(calls.at(-1)!.body.get('default_payment_method')).toBe('pm_new');

    // A newer card stays: going back to the earlier link changes nothing
    await startCardChange(v, 'st-ana');
    const newer = `cs_test_${made}`;
    Object.assign(sessions.get(newer)!, { status: 'complete', setup_intent: { payment_method: 'pm_newer' } });
    expect(await finishCardChange(v, newer, { userId: 'st-ana' })).toBe(true);
    calls.length = 0;
    expect(await finishCardChange(v, session, { userId: 'st-ana' })).toBe(false);
    expect(calls.some((c) => c.body.has('default_payment_method'))).toBe(false);
  });

  it('cannot disconnect while a subscription charges it; afterwards a late payment there is refunded', async () => {
    await a().insert(venueMember).values({ venueId: v.id, userId: 'st-ana', role: 'owner' })
      .onConflictDoUpdate({ target: [venueMember.venueId, venueMember.userId], set: { role: 'owner' } });
    await a().update(venue).set({ stripeAccount: 'acct_club', stripeReady: true }).where(eq(venue.id, v.id));
    await a().update(membership).set({ stripeAccount: 'acct_club' }).where(eq(membership.stripeSubscription, 'sub_card'));
    await expect(disconnectStripe(v, 'st-ana')).rejects.toThrow('still charging');
    // Cancelled, but with a charge Stripe is still retrying
    await a().update(membership).set({ endsAt: new Date(Date.now() + 86_400_000) }).where(eq(membership.stripeSubscription, 'sub_card'));
    openInvoices = [{ id: 'in_open' }];
    await expect(disconnectStripe(v, 'st-ana')).rejects.toThrow('still trying to collect');
    openInvoices = [];

    const { paymentId } = await hold(1140);
    await startCheckout({ ...v, stripeAccount: 'acct_club', stripeReady: true }, paymentId!, {}, undefined);
    const session = `cs_test_${made}`;
    await disconnectStripe(v, 'st-ana');
    expect(calls.at(-1)).toMatchObject({ path: `checkout/sessions/${session}/expire`, account: 'acct_club' });
    const [now_] = await a().select().from(venue).where(eq(venue.id, v.id));
    expect([now_.stripeAccount, now_.stripeReady]).toEqual([null, false]);

    pays(session);
    expect((await completeCheckout(session, new Date(), 'acct_club')).result).toBe('refunded');
    expect((await state(paymentId!)).status).toBe('pending');
  });
});

describe('Stripe webhooks and keys', () => {
  const sign = (body: string, at: number) => `t=${at},v1=${createHmac('sha256', 'whsec_x').update(`${at}.${body}`).digest('hex')}`;

  it('only accepts signed, recent webhooks', () => {
    const at = Math.floor(now.getTime() / 1000);
    expect(signedByStripe('{}', sign('{}', at), 'whsec_x', now)).toBe(true);
    expect(signedByStripe('{ }', sign('{}', at), 'whsec_x', now)).toBe(false);
    expect(signedByStripe('{}', sign('{}', at - 600), 'whsec_x', now)).toBe(false);
    expect(signedByStripe('{}', sign('{}', at), '', now)).toBe(false);
  });

  it('does not use a live key unasked, and a published site has to ask for test payments', () => {
    expect(stripeKey({ STRIPE_SECRET_KEY: 'sk_live_x' })).toBeUndefined();
    expect(stripeKey({ NODE_ENV: 'production', STRIPE_SECRET_KEY: 'sk_test_x' })).toBeUndefined();
    expect(stripeKey({ NODE_ENV: 'production', PAGOS_SIMULADOS: 'si', STRIPE_SECRET_KEY: 'sk_test_x' })).toBe('sk_test_x');
    expect(configProblems({ BETTER_AUTH_URL: 'https://x.example', STRIPE_SECRET_KEY: 'sk_live_x' }).join()).toContain('PAGOS_REALES');
  });

  const real = { NODE_ENV: 'production', PAGOS_REALES: 'si', STRIPE_SECRET_KEY: 'sk_live_x', BETTER_AUTH_URL: 'https://x.example' };
  const unconnected = { payAtVenue: false, stripeReady: false, stripeAccount: null };

  it('uses a live key only on a published site that asks for real money', () => {
    expect(stripeKey(real)).toBe('sk_live_x');
    for (const other of [
      { PAGOS_REALES: undefined }, { PAGOS_SIMULADOS: 'si' }, { NODE_ENV: 'development' },
      { VERCEL_ENV: 'preview' }, { BETTER_AUTH_URL: 'http://localhost:3000' },
    ]) expect(liveMode({ ...real, ...other })).toBe(false);
    expect(configProblems({ ...real, STRIPE_WEBHOOK_SECRET: 'w' }).join()).toContain('STRIPE_CONNECT_WEBHOOK_SECRET');
  });

  it('with real money, a venue without its own account takes payment at the venue', () => {
    expect(onlinePayments(unconnected, real)).toBe(false);
    expect(paysAtVenue(unconnected, real)).toBe(true);
    expect(paysAtVenue({ payAtVenue: false, stripeReady: true, stripeAccount: 'acct_club' }, real)).toBe(false);
  });

  it('never opens a real charge in the platform’s own account', async () => {
    await a().update(venue).set({ stripeAccount: null, stripeReady: false }).where(eq(venue.id, v.id));
    const { paymentId } = await hold(1200);
    for (const [key, value] of Object.entries(real)) vi.stubEnv(key, value);
    vi.stubEnv('PAGOS_SIMULADOS', '');
    calls.length = 0;
    await expect(startCheckout(v, paymentId!, {}, 2000)).rejects.toThrow('Payments here are made at the venue');
    await expect(payOnSite(v, paymentId!, {}, 2000)).rejects.toThrow('Payments here are made at the venue');
    expect(calls).toEqual([]);
    vi.unstubAllEnvs();
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fake');
    expect((await state(paymentId!)).status).toBe('pending');
  });

  it('sends the data the way Stripe wants it', () => {
    expect(String(form({ a: [{ b: { c: 1 } }], d: ['card'], e: undefined }))).toBe('a%5B0%5D%5Bb%5D%5Bc%5D=1&d%5B0%5D=card');
  });
});
