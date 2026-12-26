import '../scripts/env';
import { eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, clientNote, user, venue, venueMember } from '@/db/schema';
import type { Venue } from '@/lib/bookings';
import { clientList, importClients, readRows } from '@/lib/clients';
import { setupSteps } from '@/lib/setup';
import { saveBusiness } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const ids = ['onb-boss', 'onb-staff'];
let v: Venue;

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-onboarding'));
  if (old) {
    for (const table of [auditLog, clientNote, venueMember]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(inArray(user.id, ids));
  await a().delete(user).where(like(user.email, '%@onboarding.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-onboarding', name: 'Onboarding', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  for (const id of ids) await a().insert(user).values({ id, name: id, email: `${id}@onboarding.test` });
  await a().insert(venueMember).values([{ venueId: v.id, userId: 'onb-boss', role: 'owner' }, { venueId: v.id, userId: 'onb-staff', role: 'staff' }]);
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

describe('rows copied from a spreadsheet', () => {
  it('reads tabs, semicolons and commas, and leaves the column names out', () => {
    expect(readRows('Name\tEmail\tMobile\nAna Gil\tana@x.es\t600 111 222\n').rows).toEqual([{ name: 'Ana Gil', email: 'ana@x.es', phone: '+34600111222' }]);
    expect(readRows('ana@x.es;Ana;Gil;123').rows).toEqual([{ name: 'Ana Gil', email: 'ana@x.es', phone: null }]);
    expect(readRows('"Ana","ana@x.es"\nno email here')).toEqual({ rows: [{ name: 'Ana', email: 'ana@x.es', phone: null }], skipped: 1 });
  });
});

describe('bringing clients in', () => {
  it('only the owner can', async () => {
    await expect(importClients(v, 'onb-staff', 'a@onboarding.test')).rejects.toThrow(/permission/);
  });

  it('lists them, once each, and keeps what was already written', async () => {
    const pasted = 'Ana,ana@onboarding.test,600111222\nAna,ana@onboarding.test,600999999\nBea,bea@onboarding.test\nBoss,onb-boss@onboarding.test';
    expect(await importClients(v, 'onb-boss', pasted)).toEqual({ added: 3, skipped: 0 });
    const list = await clientList(v, 'onb-boss');
    expect(list.map((c) => c.name)).toEqual(['Ana', 'Bea']);
    expect(list[0].phone).toBe('+34600111222');
    // The owner keeps the role
    const [boss] = await a().select().from(venueMember).where(eq(venueMember.userId, 'onb-boss'));
    expect(boss.role).toBe('owner');
  });
});

describe('set up', () => {
  it('business details count once name, tax ID and email are there', async () => {
    const done = async () => (await setupSteps((await a().select().from(venue).where(eq(venue.id, v.id)))[0])).find((s) => s.id === 'business')!.done;
    expect(await done()).toBe(false);
    await expect(saveBusiness(v, 'onb-staff', { legalName: 'X', taxId: '', legalAddress: '', contactEmail: '' })).rejects.toThrow(/permission/);
    await saveBusiness(v, 'onb-boss', { legalName: 'Golf SL', taxId: 'B00000000', legalAddress: '', contactEmail: 'hi@onboarding.test' });
    expect(await done()).toBe(true);
  });
});
