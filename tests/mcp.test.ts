import '../scripts/env';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, closure, moneyEntry, oauthClient, oauthConsent, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { connectedApps, disconnect, consentFor } from '@/lib/apps';
import type { Venue } from '@/lib/bookings';
import { calendarFor, freeSlots, monthReport, myVenues } from '@/lib/mcp-data';
import { change } from '@/lib/mcp-write';
import { history, staffBook } from '@/lib/staff';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date();
let v: Venue;
let sim: string;
const ids = { boss: 'mcp-boss', staff: 'mcp-staff', player: 'mcp-player' };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(now.getTime() + 3 * 86_400_000));

async function wipe() {
  await a().delete(oauthClient).where(eq(oauthClient.clientId, 'mcp-client'));
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-mcp'));
  if (old) {
    await a().delete(moneyEntry).where(eq(moneyEntry.venueId, old.id));
    for (const table of [auditLog, payment, booking, closure, venueMember, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(inArray(user.id, Object.values(ids)));
  await a().delete(user).where(eq(user.email, 'customer@mcp.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-mcp', name: 'MCP', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 9 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 840 })));
  for (const id of Object.values(ids)) await a().insert(user).values({ id, name: id, email: `${id}@mcp.test` });
  await a().insert(venueMember).values([
    { venueId: v.id, userId: ids.boss, role: 'owner' }, { venueId: v.id, userId: ids.staff, role: 'staff' }, { venueId: v.id, userId: ids.player, role: 'player' },
  ]);
  // No name: the account takes the email as its name
  await staffBook(v, ids.boss, { email: 'customer@mcp.test', name: '' }, { resourceId: sim, day, startMin: 660, slots: 1, players: 1 }, now);
});
afterAll(async () => {
  await wipe();
  await admin.end();
  await pool.end();
});

describe('what an LLM can read', () => {
  it('only venues where you are on the team', async () => {
    expect((await myVenues(ids.staff)).map((x) => x.venue.slug)).toEqual(['test-mcp']);
    expect(await myVenues(ids.player)).toEqual([]);
    await expect(calendarFor(ids.player, 'test-mcp', day)).rejects.toThrow(/access/);
  });

  it('the calendar carries no emails, not even when they stand in for a name', async () => {
    const data = await calendarFor(ids.staff, 'test-mcp', day);
    expect(data.bookings).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain('@');
  });

  it('free slots skip what is booked', async () => {
    const data = await freeSlots(ids.staff, 'test-mcp', day, now);
    expect(data.simulators[0].free).toEqual(['10:00–11:00', '12:00–14:00']);
  });

  it('only the owner sees the figures', async () => {
    await expect(monthReport(ids.staff, 'test-mcp')).rejects.toThrow(/owner/);
    expect((await monthReport(ids.boss, 'test-mcp')).venue).toBe('MCP');
  });

  const actor = (userId = ids.staff) => ({ userId, app: { id: 'mcp-client', name: 'Test assistant' } });
  const request = () => ({ venue: 'test-mcp', day, time: '13:00', simulator: 's1', players: 2, customer_email: 'customer@mcp.test' });
  const done = async (name: Parameters<typeof change>[1], args: Record<string, unknown>) => {
    const first = await change(actor(), name, args, now);
    return change(actor(), name, { ...args, code: (first as { code: string }).code }, now);
  };

  it('the first call only says what would happen', async () => {
    const first = await change(actor(), 'book', request(), now);
    expect(first).toMatchObject({ not_done: true });
    expect((await calendarFor(ids.staff, 'test-mcp', day)).bookings).toHaveLength(1);
  });

  it('the code is only valid for that change and that person', async () => {
    const { code } = (await change(actor(), 'book', request(), now)) as { code: string };
    await expect(change(actor(), 'book', { ...request(), time: '12:00', code }, now)).rejects.toThrow(/code/);
    await expect(change(actor(ids.boss), 'book', { ...request(), code }, now)).rejects.toThrow(/code/);
    await expect(change(actor(), 'book', { ...request(), code }, new Date(now.getTime() + 11 * 60_000))).rejects.toThrow(/code/);
    await expect(change(actor(ids.player), 'book', request(), now)).rejects.toThrow(/access/);
  });

  it('with a yes it books, moves and cancels, and the history says which assistant did it', async () => {
    await done('book', request());
    const id = async (from: string) => (await calendarFor(ids.staff, 'test-mcp', day)).bookings.find((r) => r.from === from)!.id;
    await done('move', { venue: 'test-mcp', booking: await id('13:00'), day, time: '12:00' });
    await done('cancel', { venue: 'test-mcp', booking: await id('12:00') });
    expect((await calendarFor(ids.staff, 'test-mcp', day)).bookings).toHaveLength(1);
    const rows = await history(v, ids.boss);
    expect(rows.filter((r) => r.via === 'Test assistant').length).toBeGreaterThanOrEqual(3);
    expect(rows.some((r) => r.via === null)).toBe(true);
  });

  it('does not cancel what is paid, because it would refund money', async () => {
    const [first] = (await calendarFor(ids.staff, 'test-mcp', day)).bookings;
    // Already on the first call: it is never proposed
    await expect(change(actor(), 'cancel', { venue: 'test-mcp', booking: first.id }, now)).rejects.toThrow(/returns money/);
    expect((await calendarFor(ids.staff, 'test-mcp', day)).bookings).toHaveLength(1);
  });

  it('does not close a day with bookings, and closes and reopens a free one', async () => {
    await expect(done('close_day', { venue: 'test-mcp', day })).rejects.toThrow(/bookings/);
    const free = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(now.getTime() + 9 * 86_400_000));
    await done('close_day', { venue: 'test-mcp', day: free, reason: 'Works' });
    expect((await calendarFor(ids.staff, 'test-mcp', free)).closed).toBe('Works');
    await done('reopen_day', { venue: 'test-mcp', day: free });
    expect((await calendarFor(ids.staff, 'test-mcp', free)).closed).toBeNull();
  });

  it('disconnecting an app removes its permission', async () => {
    await a().insert(oauthClient).values({ id: 'mcp-c', clientId: 'mcp-client', name: 'Test', redirectUris: ['http://localhost/x'] });
    await a().insert(oauthConsent).values({ id: 'mcp-consent', clientId: 'mcp-client', userId: ids.boss, scopes: ['mcp:read'], createdAt: now, updatedAt: now });
    expect((await connectedApps(ids.boss)).map((x) => x.name)).toEqual(['Test']);
    await disconnect(ids.staff, 'mcp-client'); // another person cannot remove it
    expect(await consentFor(ids.boss, 'mcp-client')).not.toBeNull();
    await disconnect(ids.boss, 'mcp-client');
    expect(await consentFor(ids.boss, 'mcp-client')).toBeNull();
  });
});
