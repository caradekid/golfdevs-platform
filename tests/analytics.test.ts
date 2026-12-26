import { eq, like, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, moneyEntry, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { exportCsv, report } from '@/lib/analytics';
import { book, cancel, type Venue } from '@/lib/bookings';
import { settle } from '@/lib/payments';
import { staffBook } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
// Refunds are dated by the database clock, so the real one is used here
const now = new Date();
let v: Venue;
let sim: string;
const ids = { boss: 'an-boss', ana: 'an-ana' };

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-dashboard'));
  if (old) {
    for (const table of [auditLog, booking, venueMember, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@dashboard.test'));
}

const month = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now).slice(0, 7);

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-dashboard', name: 'Dashboard', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 9 }).returning();
  const [s] = await a().insert(resource).values({ venueId: v.id, name: '=S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  sim = s.id;
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 0, closesMin: 1440 })));
  for (const id of Object.values(ids)) await a().insert(user).values({ id, name: id, email: `${id}@dashboard.test` });
  await a().insert(venueMember).values({ venueId: v.id, userId: ids.boss, role: 'owner' });
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(now.getTime() + 2 * 86_400_000));

describe('dashboard', () => {
  it('adds up the revenue day by day', async () => {
    const r = await report(v, ids.boss, undefined, now);
    expect(r.daily.at(-1) ?? 0).toBe(r.net);
    expect(r.previousDaily).toHaveLength(new Date(Date.UTC(Number(r.month.slice(0, 4)), Number(r.month.slice(5)) - 1, 0)).getUTCDate());
  });

  it('the figures match the payments, refunds included', async () => {
    const req = (startMin: number) => ({ resourceId: sim, day: tomorrow, startMin, slots: 1, players: 1 });
    const paid = await book(v, ids.ana, req(600), undefined, now);
    await settle(v, paid.paymentId!, now);
    await settle(v, paid.paymentId!, now); // the same webhook twice does not record two charges
    const gone = await book(v, ids.ana, req(720), undefined, now);
    await settle(v, gone.paymentId!, now);
    await cancel(v, ids.ana, gone.id, now);
    await staffBook(v, ids.boss, { email: `${ids.ana}@dashboard.test`, name: '' }, req(840), now);
    await book(v, ids.ana, req(960), undefined, now); // unpaid: does not count

    const r = await report(v, ids.boss, month(), now);
    const [{ net }] = await a().select({ net: sql<number>`sum(${payment.amountCents} - ${payment.refundedCents})::int` })
      .from(payment).where(sql`${payment.venueId} = ${v.id} and ${payment.status} in ('paid', 'refunded')`);
    expect([r.charged, r.refunded, r.net]).toEqual([6000, 2000, net]);
    expect(r.byMethod).toEqual({ online: 2000, venue: 2000 });
    expect(r.customers.top).toEqual([[`${ids.ana}@dashboard.test`, 4000]]);
    expect(await a().select().from(moneyEntry).where(eq(moneyEntry.venueId, v.id))).toHaveLength(4);
  });

  it('the ledger cannot be touched and the dashboard is owner only', async () => {
    await expect(withVenue(v.id, (tx) => tx.delete(moneyEntry))).rejects.toThrow();
    await expect(withVenue(v.id, (tx) => tx.update(moneyEntry).set({ cents: 1 }))).rejects.toThrow();
    await expect(report(v, ids.ana, month(), now)).rejects.toThrow(/permission/);
    await expect(exportCsv(v, ids.ana, 'movements')).rejects.toThrow(/permission/);
  });

  it('the CSV adds up and lets no formulas through', async () => {
    const { text } = await exportCsv(v, ids.boss, 'movements', month());
    const amounts = text.trim().split('\r\n').slice(1).map((l) => Number(l.split(';').at(-1)!.replace(',', '.')));
    expect(amounts.reduce((x, y) => x + y, 0)).toBe(40);
    expect(text).toContain(`"'=S1"`);
  });
});
