import '../scripts/env';
import { eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, openingHours, priceRule, resource, session, user, venue, venueMember, verification } from '@/db/schema';
import { deleteAccount, deletionCheck, exportData } from '@/lib/account';
import { book, cancel, type Venue } from '@/lib/bookings';
import { allow } from '@/lib/throttle';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date();
let v: Venue;
let sim: string;
// One email is part of the other: deleting one must not touch the second
const ids = { ana: 'cu-ana', mariana: 'cu-mariana', boss: 'cu-boss' };
const mail = { ana: 'ana@account.test', mariana: 'mari.ana@account.test', boss: 'boss@account.test' };

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-account'));
  if (old) {
    for (const table of [auditLog, booking, venueMember, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(inArray(user.id, Object.values(ids)));
  await a().delete(verification).where(like(verification.value, '%@account.test%'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-account', name: 'Account', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 9 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 0, closesMin: 1440 })));
  for (const k of ['ana', 'mariana', 'boss'] as const) await a().insert(user).values({ id: ids[k], name: k, email: mail[k] });
  await a().insert(venueMember).values({ venueId: v.id, userId: ids.boss, role: 'owner' });
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

describe('personal data', () => {
  let mine: string;

  it("exports your own data and nothing of other people's", async () => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(now.getTime() + 3 * 86_400_000));
    const slot = (startMin: number) => ({ resourceId: sim, day, startMin, slots: 1, players: 1 });
    mine = (await book(v, ids.ana, slot(600), undefined, now)).id;
    await book(v, ids.mariana, slot(660), undefined, now);
    const data = await exportData(ids.ana);
    const place = data.venues.find((p) => p.venue === 'Account')!;
    expect(data.account.email).toBe(mail.ana);
    expect(place.bookings.map((b) => b.id)).toEqual([mine]);
    expect(JSON.stringify(data)).not.toContain(mail.mariana);
  });

  it('does not delete with upcoming bookings, or someone on the team', async () => {
    await expect(deleteAccount(ids.ana, false)).rejects.toThrow(/upcoming bookings/);
    expect((await deletionCheck(ids.boss)).blockers[0]).toMatch(/team/);
  });

  it('deletes the person and keeps the figures', async () => {
    await cancel(v, ids.ana, mine, now);
    await a().insert(session).values({ id: 'cu-s', userId: ids.ana, token: 'cu-t', expiresAt: new Date(now.getTime() + 1000) });
    await deleteAccount(ids.ana, true);
    const [ghost] = await a().select().from(user).where(eq(user.id, ids.ana));
    expect(ghost.email).toBe('borrado-cu-ana@borrado.invalid');
    expect(ghost.name).toBe('');
    expect(await a().select().from(session).where(eq(session.userId, ids.ana))).toHaveLength(0);
    expect(await a().select().from(booking).where(eq(booking.id, mine))).toHaveLength(1);
    const history = (await a().select().from(auditLog).where(eq(auditLog.venueId, v.id))).map((r) => r.detail).join('\n');
    expect(history).toContain('(deleted account)');
    expect(history).toContain(mail.mariana);
    expect(history).not.toMatch(/(^|[\s(])ana@account\.test/);
  });
});

describe('abuse throttling', () => {
  it('blocks past the maximum and allows again after ten minutes', async () => {
    const key = `test:${now.getTime()}`;
    for (let i = 0; i < 3; i++) expect(await allow(key, 3, now)).toBe(true);
    expect(await allow(key, 3, now)).toBe(false);
    expect(await allow(key, 3, new Date(now.getTime() + 11 * 60_000))).toBe(true);
  });
});
