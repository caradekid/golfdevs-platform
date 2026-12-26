import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, integrationLink, integrationSale, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { type Venue } from '@/lib/bookings';
import { connect, connectionOf, disconnect, sendSales } from '@/lib/integrations';
import { open, seal } from '@/lib/secrets';
import { staffBook } from '@/lib/staff';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-07-05T06:00:00Z');
let v: Venue;
let sim: string;

// Holded, faked: what it was sent, and what it answers next
const sent: { url: string; key: string; body?: { date: string; items: { name: string; price: string; taxes: string[] }[] } }[] = [];
let answer = 201;
vi.stubGlobal('fetch', async (url: string, init: { headers: { authorization: string }; body?: string }) => {
  sent.push({ url, key: init.headers.authorization, body: init.body ? JSON.parse(init.body) : undefined });
  return new Response(JSON.stringify({ id: `doc-${sent.length}` }), { status: answer });
});
const posts = () => sent.filter((s) => s.body);

async function clean() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-integrations'));
  if (old) {
    for (const table of [auditLog, integrationSale, integrationLink, payment, booking, venueMember, openingHours, priceRule, resource]) {
      await a().delete(table).where(eq(table.venueId, old.id));
    }
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@integrations.test'));
}

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-integrations', name: 'Test', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 1210 });
  await a().insert(user).values({ id: 'int-boss', name: 'Boss', email: 'boss@integrations.test' });
  await a().insert(venueMember).values({ venueId: v.id, userId: 'int-boss', role: 'owner' });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await clean();
  await admin.end();
  await pool.end();
});

const sell = (startMin: number, at: Date) =>
  staffBook(v, 'int-boss', { email: 'ana@integrations.test', name: 'Ana' }, { resourceId: sim, day: '2027-07-06', startMin, slots: 1, players: 1 }, at, 'venue', 'cash');
const lines = async () => (await connectionOf(v, 'int-boss', 'holded', now))!.lines;

describe('integrations', () => {
  it('stores the key encrypted', () => {
    expect(seal('secret-key')).not.toContain('secret');
    expect(open(seal('secret-key'))).toBe('secret-key');
  });

  it('does not connect with a key that is rejected', async () => {
    answer = 401;
    await expect(connect(v, 'int-boss', 'holded', 'bad', 21, now)).rejects.toThrow('does not accept');
    expect(await connectionOf(v, 'int-boss', 'holded')).toBeNull();
    answer = 201;
  });

  it('sends each sale collected since connecting, once, with VAT taken out of the price', async () => {
    await sell(600, new Date(now.getTime() - 3_600_000)); // before connecting
    await connect(v, 'int-boss', 'holded', 'good', 21, now);
    await sell(660, new Date(now.getTime() + 60_000));
    await Promise.all([sendSales(v, 'holded', now), sendSales(v, 'holded', now)]);
    await sendSales(v, 'holded', now);
    expect(posts()).toHaveLength(1);
    expect(posts()[0].key).toBe('Bearer good');
    expect(posts()[0].body).toMatchObject({ date: '2027-07-05', items: [{ name: 'Reserva', price: '10.0000', taxes: ['s_iva_21'] }] });
    expect(await lines()).toMatchObject([{ state: 'sent', cents: 1210, name: 'Ana' }]);
  });

  it('keeps a failed one until someone sends it again', async () => {
    answer = 500;
    await sell(720, new Date(now.getTime() + 120_000));
    await sendSales(v, 'holded', now);
    await sendSales(v, 'holded', now);
    expect(posts()).toHaveLength(2);
    const failed = (await lines()).find((l) => l.state === 'failed')!;
    expect(failed.reason).toBe('no_answer');
    answer = 201;
    await sendSales(v, 'holded', now, failed.paymentId);
    expect(posts()).toHaveLength(3);
    expect((await lines()).every((l) => l.state === 'sent')).toBe(true);
  });

  it('stops sending once disconnected', async () => {
    await disconnect(v, 'int-boss', 'holded');
    await sell(780, new Date(now.getTime() + 180_000));
    await sendSales(v, 'holded', now);
    expect(posts()).toHaveLength(3);
  });
});
