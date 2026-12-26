import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import { booking, openingHours, priceRule, resource, venue, venueMember } from '@/db/schema';
import { withVenue } from '@/db/tenant';

let a: string;
let b: string;

beforeAll(async () => {
  const rows = await db.select().from(venue);
  a = rows.find((v) => v.slug === 'norte-indoor')!.id;
  b = rows.find((v) => v.slug === 'canary-swing')!.id;
});
afterAll(() => pool.end());

// Postgres errors arrive wrapped by Drizzle: the reason is in `cause`
const reason = (p: Promise<unknown>) => p.then(() => 'no error', (e) => String(e.cause?.message ?? e.message));

describe('isolation between venues', () => {
  it('the application cannot bypass RLS', async () => {
    const { rows } = await db.execute(sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`);
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it.each([['venue_member', venueMember], ['resource', resource], ['opening_hours', openingHours], ['price_rule', priceRule]])(
    '%s: each venue sees only its own, and without a venue nothing is visible',
    async (_name, table) => {
      const own = await withVenue(a, (tx) => tx.select().from(table));
      expect(own.length).toBeGreaterThan(0);
      expect(own.every((r) => r.venueId === a)).toBe(true);
      expect(await withVenue(a, (tx) => tx.select().from(table).where(eq(table.venueId, b)))).toEqual([]);
      expect(await db.select().from(table)).toEqual([]);
    },
  );

  it('from A you cannot write to B', async () => {
    const attempt = withVenue(a, (tx) =>
      tx.insert(resource).values({ venueId: b, name: 'intruder', kind: 'private', capacity: 1, sortOrder: 99 }));
    expect(await reason(attempt)).toMatch(/row-level security/);
  });

  it('from A you cannot change or delete what belongs to B', async () => {
    const updated = await withVenue(a, (tx) => tx.update(resource).set({ name: 'x' }).where(eq(resource.venueId, b)).returning());
    const deleted = await withVenue(a, (tx) => tx.delete(resource).where(eq(resource.venueId, b)).returning());
    expect([updated, deleted]).toEqual([[], []]);
  });

  it("a booking cannot take another venue's simulator", async () => {
    const [foreign] = await withVenue(b, (tx) => tx.select().from(resource).limit(1));
    const [{ userId }] = await withVenue(a, (tx) => tx.select().from(venueMember).limit(1));
    const attempt = withVenue(a, (tx) => tx.insert(booking).values({
      venueId: a, resourceId: foreign.id, userId, players: 1, priceCents: 0,
      startsAt: new Date('2099-01-01T10:00:00Z'), endsAt: new Date('2099-01-01T11:00:00Z'),
    }));
    expect(await reason(attempt)).toMatch(/foreign key/);
  });

  it("a price rule cannot point to another venue's simulator", async () => {
    const [foreign] = await withVenue(b, (tx) => tx.select().from(resource).limit(1));
    const attempt = withVenue(a, (tx) =>
      tx.insert(priceRule).values({ venueId: a, resourceId: foreign.id, fromMin: 0, toMin: 60, centsPerSlot: 1 }));
    expect(await reason(attempt)).toMatch(/foreign key/);
  });
});
