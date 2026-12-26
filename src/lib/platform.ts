import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { openingHours, priceRule, resource, venue, venueMember } from '@/db/schema';
import { BookingError } from './bookings';
import { simulatedPayments } from './env';
import { accountFor, log } from './staff';

/** Who can add venues: the emails in PLATFORM_ADMINS. Without the variable, nobody. */
export const isPlatformAdmin = (email: string, env: Record<string, string | undefined> = process.env) =>
  (env.PLATFORM_ADMINS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());

export const TIMEZONES = { 'Europe/Madrid': 'Mainland Spain or Balearics', 'Atlantic/Canary': 'Canary Islands' } as const;

export type NewVenue = {
  name: string; timezone: string; opensMin: number; closesMin: number; closedDays: number[];
  simulators: number; capacity: number; slotMinutes: number; hourCents: number; ownerEmail: string;
};

const slugOf = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

function check(input: NewVenue) {
  const name = input.name.trim();
  if (!name || name.length > 60 || !slugOf(name)) throw new BookingError('Give the venue a name (60 characters at most)');
  if (!(input.timezone in TIMEZONES)) throw new BookingError('Choose where it is');
  if (![15, 30, 60].includes(input.slotMinutes)) throw new BookingError('Slot length must be 15, 30 or 60 minutes');
  if (!whole(input.opensMin, 0, 1439) || !whole(input.closesMin, 1, 1440) || input.closesMin - input.opensMin < input.slotMinutes) {
    throw new BookingError('Check the opening hours: at least one booking has to fit');
  }
  if (input.closedDays.length >= 7) throw new BookingError('It has to open on at least one day');
  if (!whole(input.simulators, 1, 20)) throw new BookingError('Between 1 and 20 simulators');
  if (!whole(input.capacity, 1, 20)) throw new BookingError('Between 1 and 20 players per simulator');
  if (!whole(input.hourCents, 0, 100_000)) throw new BookingError('Check the hourly price');
  return name;
}

/** Creates a venue ready for bookings: hours, simulators, price and owner. All or nothing. */
export async function createVenue(actor: { id: string; email: string }, input: NewVenue) {
  if (!isPlatformAdmin(actor.email)) throw new BookingError('You do not have permission to do this');
  const name = check(input);
  const id = randomUUID();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.venue_id', ${id}, true)`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('new-venue'))`);
    let slug = slugOf(name);
    for (let n = 2; (await tx.select({ id: venue.id }).from(venue).where(eq(venue.slug, slug))).length; n++) slug = `${slugOf(name)}-${n}`;
    const [created] = await tx.insert(venue).values({ id, slug, name, timezone: input.timezone, slotMinutes: input.slotMinutes, payAtVenue: !simulatedPayments() }).returning();
    await tx.insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].filter((d) => !input.closedDays.includes(d))
      .map((weekday) => ({ venueId: id, weekday, opensMin: input.opensMin, closesMin: input.closesMin })));
    for (let n = 1; n <= input.simulators; n++) {
      const [sim] = await tx.insert(resource).values({ venueId: id, name: `Simulator ${n}`, kind: 'private', capacity: input.capacity, sortOrder: n - 1 }).returning({ id: resource.id });
      await tx.insert(priceRule).values({ venueId: id, resourceId: sim.id, fromMin: 0, toMin: 1440, centsPerSlot: Math.round((input.hourCents * input.slotMinutes) / 60) });
    }
    const boss = await accountFor(tx, input.ownerEmail.trim() || actor.email, '');
    await tx.insert(venueMember).values({ venueId: id, userId: boss.id, role: 'owner' });
    await log(tx, created, actor.id, 'Venue created', `${name}, owner ${boss.email}`);
    return { venue: created, owner: boss };
  });
}
