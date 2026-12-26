import { eq, inArray, like } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { auditLog, booking, clientNote, openingHours, priceRule, resource, user, venue, venueMember } from '@/db/schema';
import { exportData, deleteAccount } from '@/lib/account';
import type { Venue } from '@/lib/bookings';
import { clientFile, clientList, mobile, saveContact, whatsapp } from '@/lib/clients';
import { markPaid, staffBook } from '@/lib/staff';

// Its own venue, so it does not clash with the other tests running at the same time
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const now = new Date('2027-06-07T06:00:00Z');
const after = new Date('2027-06-20T06:00:00Z');
let v: Venue;
let sim: string;
let ana: string;

async function clean() {
  const [old] = await a().select().from(venue).where(eq(venue.slug, 'test-clients'));
  if (old) {
    for (const table of [auditLog, booking, clientNote, venueMember, openingHours, priceRule, resource]) await a().delete(table).where(eq(table.venueId, old.id));
    await a().delete(venue).where(eq(venue.id, old.id));
  }
  await a().delete(user).where(like(user.email, '%@clients.test'));
  await a().delete(user).where(inArray(user.id, ana ? [ana] : []));
}

beforeAll(async () => {
  await admin.connect();
  await clean();
  [v] = await a().insert(venue).values({ slug: 'test-clients', name: 'Test', timezone: 'Europe/Madrid', slotMinutes: 60 }).returning();
  [{ id: sim }] = await a().insert(resource).values({ venueId: v.id, name: 'S1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await a().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: v.id, weekday, opensMin: 600, closesMin: 1200 })));
  await a().insert(priceRule).values({ venueId: v.id, resourceId: sim, fromMin: 0, toMin: 1440, centsPerSlot: 1000 });
  await a().insert(user).values({ id: 'cl-desk', name: 'Desk', email: 'desk@clients.test' });
  await a().insert(venueMember).values({ venueId: v.id, userId: 'cl-desk', role: 'staff' });
  await staffBook(v, 'cl-desk', { email: 'ana@clients.test', name: 'Ana' }, { resourceId: sim, day: '2027-06-09', startMin: 600, slots: 1, players: 1 }, now, 'link');
  [{ id: ana }] = await a().select().from(user).where(eq(user.email, 'ana@clients.test'));
});
afterAll(async () => {
  await clean();
  await admin.end();
  await pool.end();
});

describe('clients', () => {
  it('lists who has booked, what they owe and their next booking', async () => {
    expect(await clientList(v, 'cl-desk', now)).toEqual([expect.objectContaining({ name: 'Ana', owesCents: 1000, next: new Date('2027-06-09T08:00:00Z') })]);
  });

  it('is only for the team, and only about their own clients', async () => {
    await expect(clientList(v, ana, now)).rejects.toThrow(/permission/);
    await expect(saveContact(v, ana, ana, { note: 'x', phone: '' }, now)).rejects.toThrow(/permission/);
    expect(await clientFile(v, 'cl-desk', 'cl-desk', now)).toBeNull();
    await expect(saveContact(v, 'cl-desk', 'cl-desk', { note: 'x', phone: '' }, now)).rejects.toThrow(/find that client/);
  });

  it('keeps a note and a mobile that go into the person’s download', async () => {
    await saveContact(v, 'cl-desk', ana, { note: ' Left-handed ', phone: '612 34 56 78' }, now);
    const file = await clientFile(v, 'cl-desk', ana, now);
    expect(file).toEqual(expect.objectContaining({ note: 'Left-handed', phone: '+34612345678', creditCents: 0, subscription: undefined }));
    expect(file!.debts).toHaveLength(1);
    expect((await exportData(ana)).venues[0]).toEqual(expect.objectContaining({ teamRecord: { note: 'Left-handed', mobile: '+34612345678' } }));
  });

  it('accepts a mobile written in the usual ways, and nothing else', () => {
    expect(mobile('00351 912-345-678')).toBe('+351912345678');
    expect(mobile('  ')).toBeNull();
    expect(() => mobile('12345')).toThrow(/mobile/);
    expect(() => mobile('javascript:alert(1)')).toThrow(/mobile/);
    expect(whatsapp('+34612345678')).toBe('https://wa.me/34612345678');
  });

  it('after paying, nothing is owed; deleting the account removes the note and the person', async () => {
    const [made] = (await clientFile(v, 'cl-desk', ana, now))!.upcoming;
    await markPaid(v, 'cl-desk', made.id, now);
    expect((await clientList(v, 'cl-desk', after))[0]).toEqual(expect.objectContaining({ owesCents: 0, next: undefined }));
    // The account check looks at the real date, so the booking is moved to the past first
    await a().update(booking).set({ startsAt: new Date('2020-01-01T10:00:00Z'), endsAt: new Date('2020-01-01T11:00:00Z') }).where(eq(booking.id, made.id));
    await deleteAccount(ana, false);
    expect(await a().select().from(clientNote).where(eq(clientNote.userId, ana))).toEqual([]);
    expect(await clientList(v, 'cl-desk', after)).toEqual([]);
  });
});
