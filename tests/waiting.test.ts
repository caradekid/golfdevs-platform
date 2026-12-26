import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '@/db/client';
import { booking, resource, user, venue, waiting } from '@/db/schema';
import { joinWaiting, tellWaiting, waitingOn } from '@/lib/waiting';

const sent: string[] = [];
vi.mock('@/lib/mail', () => ({ sendMail: async (to: string) => { sent.push(to); } }));

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2031-05-10T08:00:00Z');

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-wait'));
  if (old) {
    for (const table of [waiting, booking, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@wait.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

describe('waiting list', () => {
  it('emails once, when the full time frees up', async () => {
    const [v] = await a().insert(venue).values({ slug: 'test-wait', name: 'Wait', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
    const [{ id }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
    await a().insert(user).values([
      { id: 'wt-ana', name: 'Ana', email: 'ana@wait.test' }, { id: 'wt-bo', name: 'Bo', email: 'bo@wait.test' },
    ]);
    const startsAt = new Date('2031-05-11T10:00:00Z'); // 12:00 in Madrid
    const [full] = await a().insert(booking).values({
      venueId: v.id, resourceId: id, userId: 'wt-bo', players: 1, priceCents: 0, status: 'confirmed', startsAt, endsAt: new Date('2031-05-11T11:00:00Z'),
    }).returning();

    await joinWaiting(v, 'wt-ana', '2031-05-11', 720, now);
    await joinWaiting(v, 'wt-ana', '2031-05-11', 720, now); // twice is once
    expect(await waitingOn(v, 'wt-ana', '2031-05-11')).toEqual([720]);
    await tellWaiting(v, now);
    expect(sent).toEqual([]);

    await a().update(booking).set({ status: 'cancelled' }).where(eq(booking.id, full.id));
    await tellWaiting(v, now);
    await tellWaiting(v, now);
    expect(sent).toEqual(['ana@wait.test']);
    expect(await waitingOn(v, 'wt-ana', '2031-05-11')).toEqual([]);
  });
});
