import '../scripts/env';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { createVenue, isPlatformAdmin, type NewVenue } from '@/lib/platform';
import { roleOf } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const boss = { id: 'new-admin', email: 'admin@new.test' };
const input: NewVenue = {
  name: 'Nèw Test Venue', timezone: 'Atlantic/Canary', opensMin: 600, closesMin: 1440, closedDays: [1],
  simulators: 2, capacity: 4, slotMinutes: 30, hourCents: 2500, ownerEmail: 'owner@new.test',
};

async function wipe() {
  for (const v of await a().select().from(venue).where(inArray(venue.slug, ['new-test-venue', 'new-test-venue-2']))) {
    for (const table of [auditLog, venueMember, priceRule, resource, openingHours]) await a().delete(table).where(eq(table.venueId, v.id));
    await a().delete(venue).where(eq(venue.id, v.id));
  }
  await a().delete(user).where(inArray(user.email, [boss.email, 'owner@new.test']));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  await a().insert(user).values({ ...boss, name: 'Admin' });
  vi.stubEnv('PLATFORM_ADMINS', ' Admin@new.test , other@new.test');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await wipe();
  await admin.end();
  await pool.end();
});

describe('adding venues', () => {
  it('only those on the list', async () => {
    expect(isPlatformAdmin(boss.email, {})).toBe(false);
    await expect(createVenue({ id: 'x', email: 'nobody@new.test' }, input)).rejects.toThrow(/permission/);
  });

  it('creates the venue ready to book, with its owner', async () => {
    const { venue: v, owner } = await createVenue(boss, input);
    expect(v.slug).toBe('new-test-venue');
    expect(await a().select().from(resource).where(eq(resource.venueId, v.id))).toHaveLength(2);
    expect(await a().select().from(openingHours).where(eq(openingHours.venueId, v.id))).toHaveLength(6);
    expect((await a().select().from(priceRule).where(eq(priceRule.venueId, v.id)))[0].centsPerSlot).toBe(1250);
    expect(await roleOf(v, owner.id)).toBe('owner');
    expect(await roleOf(v, boss.id)).toBeNull();
  });

  it('a repeated name does not overwrite the other one', async () => {
    expect((await createVenue(boss, input)).venue.slug).toBe('new-test-venue-2');
  });

  it('with bad data it creates nothing', async () => {
    await expect(createVenue(boss, { ...input, closesMin: 600 })).rejects.toThrow(/opening hours/);
    await expect(createVenue(boss, { ...input, hourCents: NaN })).rejects.toThrow(/price/);
    await expect(createVenue(boss, { ...input, ownerEmail: 'bad' })).rejects.toThrow(/email/);
    expect(await a().select().from(venue).where(eq(venue.slug, 'new-test-venue-3'))).toHaveLength(0);
  });
});
