import '../scripts/env';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, closure, moneyEntry, proposal, oauthClient, oauthConsent, openingHours, payment, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { connectedApps, disconnect, consentFor } from '@/lib/apps';
import type { Venue } from '@/lib/bookings';
import { assistantVenues, calendarFor, freeSlots, monthReport, myVenues } from '@/lib/mcp-data';
import { approve, change, discard, proposals } from '@/lib/mcp-write';
import { exportData } from '@/lib/account';
import { cleanUp } from '@/lib/cleanup';
import { history, saveAssistant, staffBook } from '@/lib/staff';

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
    for (const table of [proposal, auditLog, payment, booking, closure, venueMember, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(inArray(user.id, Object.values(ids)));
  await a().delete(user).where(eq(user.email, 'customer@mcp.test'));
}

beforeAll(async () => {
  await admin.connect();
  await wipe();
  [v] = await a().insert(venue).values({ slug: 'test-mcp', name: 'MCP', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 60, maxActiveBookings: 9, assistant: true }).returning();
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
  const waiting = () => proposals(v, ids.boss, now);
  const bookings = async (on = day) => (await calendarFor(ids.staff, 'test-mcp', on)).bookings;
  const done = async (name: Parameters<typeof change>[1], args: Record<string, unknown>) => {
    await change(actor(), name, args, now);
    await approve(v, ids.boss, (await waiting()).at(-1)!.id, now);
  };

  it('asking changes nothing: it leaves one proposal, however often it is asked', async () => {
    expect(await change(actor(), 'book', request(), now)).toMatchObject({ not_done: true });
    await change(actor(), 'book', request(), now);
    expect(await bookings()).toHaveLength(1);
    expect(await waiting()).toMatchObject([{ change: 'book', app: 'Test assistant', details: { sim: 'S1', who: 'customer@mcp.test' } }]);
  });

  it('only the team sees it and answers it, and it lapses after a day', async () => {
    const [{ id }] = await waiting();
    await expect(proposals(v, ids.player, now)).rejects.toThrow(/permission/);
    await expect(approve(v, ids.player, id, now)).rejects.toThrow(/permission/);
    await expect(change(actor(ids.player), 'book', request(), now)).rejects.toThrow(/access/);
    const tomorrow = new Date(now.getTime() + 25 * 60 * 60_000);
    expect(await proposals(v, ids.boss, tomorrow)).toEqual([]);
    await expect(approve(v, ids.boss, id, tomorrow)).rejects.toThrow(/waiting/);
    await discard(v, ids.staff, id, now);
    expect(await waiting()).toEqual([]);
    expect(await bookings()).toHaveLength(1);
  });

  it('once approved it books, moves and cancels, and the history says which assistant asked', async () => {
    const id = async (from: string) => (await bookings()).find((r) => r.from === from)!.id;
    await done('book', request());
    await done('move', { venue: 'test-mcp', booking: await id('13:00'), day, time: '12:00' });
    await done('cancel', { venue: 'test-mcp', booking: await id('12:00') });
    expect(await bookings()).toHaveLength(1);
    const rows = await history(v, ids.boss);
    expect(rows.filter((r) => r.via === 'Test assistant').length).toBeGreaterThanOrEqual(3);
    expect(rows.some((r) => r.via === null)).toBe(true);
    expect(await waiting()).toEqual([]);
  });

  it('two approvals of the same proposal do it once', async () => {
    await change(actor(), 'book', request(), now);
    const [{ id }] = await waiting();
    const results = await Promise.allSettled([approve(v, ids.boss, id, now), approve(v, ids.staff, id, now)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await bookings()).toHaveLength(2);
    const [, made] = await bookings();
    await done('cancel', { venue: 'test-mcp', booking: made.id });
  });

  it('never proposes cancelling what is paid, because it would refund money', async () => {
    const [first] = await bookings();
    await expect(change(actor(), 'cancel', { venue: 'test-mcp', booking: first.id }, now)).rejects.toThrow(/returns money/);
    expect(await waiting()).toEqual([]);
  });

  it('checks again on approval, and closes and reopens a free day', async () => {
    await expect(done('close_day', { venue: 'test-mcp', day })).rejects.toThrow(/bookings/);
    // Refused, so it is still there to be discarded
    const [{ id }] = await waiting();
    await discard(v, ids.boss, id, now);
    const free = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(now.getTime() + 9 * 86_400_000));
    await done('close_day', { venue: 'test-mcp', day: free, reason: 'Works' });
    expect((await calendarFor(ids.staff, 'test-mcp', free)).closed).toBe('Works');
    await done('reopen_day', { venue: 'test-mcp', day: free });
    expect((await calendarFor(ids.staff, 'test-mcp', free)).closed).toBeNull();
  });

  it('a proposal is in the named person’s download, and is deleted once it lapses', async () => {
    await change(actor(), 'book', request(), now);
    const [customer] = await a().select().from(user).where(eq(user.email, 'customer@mcp.test'));
    const data = await exportData(customer.id);
    expect(data.venues.find((x) => x.venue === 'MCP')).toMatchObject({ proposals: [{ change: 'book' }] });
    await cleanUp(new Date(now.getTime() + 25 * 60 * 60_000));
    expect(await a().select().from(proposal).where(eq(proposal.venueId, v.id))).toEqual([]);
  });

  it('deleting an account takes the proposals that name the person', async () => {
    await change(actor(), 'book', { ...request(), customer_email: 'gone@mcp.test' }, now);
    await admin.query("insert into \"user\" (id, name, email) values ('mcp-gone', 'Gone', 'gone@mcp.test')");
    await admin.query("select forget_user('mcp-gone')");
    expect(await waiting()).toEqual([]);
    await admin.query("delete from \"user\" where id = 'mcp-gone'");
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

describe('the switch', () => {
  const book = () => change({ userId: ids.staff, app: { id: 'mcp-client', name: 'Test' } }, 'close_day', { venue: 'test-mcp', day }, now);
  const current = async () => (await a().select().from(venue).where(eq(venue.id, v.id)))[0];

  it('only the owner moves it', async () => {
    await expect(saveAssistant(v, ids.staff, false)).rejects.toThrow();
    await expect(saveAssistant(v, ids.player, false)).rejects.toThrow();
    expect((await current()).assistant).toBe(true);
  });

  it('off: the venue gives an assistant nothing, and takes nothing from it', async () => {
    await a().delete(proposal).where(eq(proposal.venueId, v.id));
    await a().delete(booking).where(eq(booking.venueId, v.id));
    await book();
    const [waiting] = await proposals(v, ids.boss);
    await saveAssistant(v, ids.boss, false);

    expect(await assistantVenues(ids.boss)).toEqual([]);
    for (const read of [() => calendarFor(ids.boss, 'test-mcp', day), () => freeSlots(ids.boss, 'test-mcp', day), () => monthReport(ids.boss, 'test-mcp'), book]) {
      await expect(read()).rejects.toThrow(/turned off/);
    }
    expect(await proposals(v, ids.boss)).toEqual([]);
    await expect(approve(v, ids.boss, waiting.id)).rejects.toThrow(/turned off/);
    // The website still works for the team
    expect((await myVenues(ids.boss)).map((x) => x.venue.slug)).toEqual(['test-mcp']);
  });

  it('a new venue starts off, and each change is written down with who made it', async () => {
    await saveAssistant(v, ids.boss, true);
    await saveAssistant(v, ids.boss, true);
    const entries = (await history(v, ids.boss)).filter((e) => e.action.startsWith('Assistant'));
    expect(entries.map((e) => e.action).sort()).toEqual(['Assistant turned off', 'Assistant turned on']);
    const [fresh] = await a().insert(venue).values({ slug: 'test-mcp-new', name: 'New', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
    await a().delete(venue).where(eq(venue.id, fresh.id));
    expect(fresh.assistant).toBe(false);
  });
});
