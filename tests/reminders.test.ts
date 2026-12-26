import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '@/db/client';
import { booking, resource, user, venue } from '@/db/schema';
import { sendReminders } from '@/lib/reminders';

const sent: { to: string; subject: string }[] = [];
let broken = false;
vi.mock('@/lib/mail', () => ({
  sendMail: async (to: string, subject: string) => {
    if (broken) throw new Error('down');
    sent.push({ to, subject });
  },
}));

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2031-05-10T16:00:00Z');
const mine = () => sent.filter((m) => m.to.endsWith('@remind.test'));

async function wipe() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-remind'));
  if (old) {
    for (const table of [booking, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@remind.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  const [v] = await a().insert(venue).values({ slug: 'test-remind', name: 'Remind', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  const [{ id }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(user).values({ id: 'rm-ana', name: 'Ana', email: 'ana@remind.test', locale: 'es' });
  const at = (starts: string, status: 'confirmed' | 'cancelled' = 'confirmed') => ({
    venueId: v.id, resourceId: id, userId: 'rm-ana', players: 1, priceCents: 0, status,
    startsAt: new Date(starts), endsAt: new Date(Date.parse(starts) + 3_600_000),
  });
  // Tomorrow in Madrid runs from 22:00 UTC today to 22:00 UTC tomorrow
  await a().insert(booking).values([
    at('2031-05-10T22:00:00Z'), at('2031-05-10T18:00:00Z'), at('2031-05-11T22:00:00Z'), at('2031-05-11T10:00:00Z', 'cancelled'),
  ]);
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

describe('booking reminders', () => {
  it("sends one for each of tomorrow's bookings, once, in the player's language", async () => {
    broken = true;
    expect((await sendReminders(now)).failed).toBeGreaterThan(0);
    broken = false;
    await sendReminders(now); // what failed goes out on another run
    await sendReminders(now);
    expect(mine()).toEqual([{ to: 'ana@remind.test', subject: 'Tu reserva en Remind es mañana' }]);
  });
});
