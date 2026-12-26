import { eq, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { pool } from '@/db/client';
import { verification, venue } from '@/db/schema';
import { auth } from '@/lib/auth';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const wipe = async () => {
  await a().delete(venue).where(eq(venue.slug, 'test-sender'));
  await a().delete(verification).where(like(verification.value, '%@sender.test%'));
  await admin.query("delete from sign_in_attempt where key like '%sender.test%'").catch(() => {});
};

beforeAll(async () => {
  await admin.connect();
  await wipe();
  await a().insert(venue).values({ slug: 'test-sender', name: 'Sender Club', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 14, maxActiveBookings: 3 });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await wipe();
  await admin.end();
  await pool.end();
});

it('a sign-in link asked from a venue page comes from that venue', async () => {
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('MAIL_FROM', 'Bookings <bookings@sample.test>');
  const sent: { from: string }[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{}'); });
  await auth.api.signInMagicLink({ body: { email: `${Date.now()}@sender.test`, callbackURL: '/v/test-sender?day=2027-01-01' }, headers: new Headers() });
  expect(sent.map((m) => m.from)).toEqual(['"Sender Club" <bookings@sample.test>']);
});
