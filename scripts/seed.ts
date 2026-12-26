// Two made-up, very different venues. Safe to run more than once.
import './env';
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import { Client } from 'pg';
import * as s from '../src/db/schema';

type Price = [from: number, to: number, cents: number, weekdays?: number[]];
type Sim = { name: string; kind: 'private' | 'shared_seat'; capacity: number; perPlayer?: boolean; prices: Price[] };
type Venue = {
  slug: string; name: string; timezone: string; slotMinutes: number; owner: string;
  maxAdvanceDays: number; maxActiveBookings: number; cancelNoticeHours: number;
  hours: Record<number, [number, number]>; sims: Sim[];
};

const h = (n: number) => n * 60;
const every = (days: number[], range: [number, number]) => Object.fromEntries(days.map((d) => [d, range]));

const north: Venue = {
  slug: 'norte-indoor', name: 'Norte Indoor Golf', timezone: 'Europe/Madrid', slotMinutes: 30, owner: 'owner@norte.test',
  maxAdvanceDays: 14, maxActiveBookings: 3, cancelNoticeHours: 24,
  hours: { ...every([1, 2, 3, 4, 5], [h(10), h(23)]), ...every([0, 6], [h(9), h(21)]) },
  sims: [1, 2, 3, 4].map((n) => ({
    name: `Simulator ${n}`, kind: 'private' as const, capacity: 4,
    prices: [
      [0, h(17), 1200, [1, 2, 3, 4, 5]], [h(17), h(24), 1800, [1, 2, 3, 4, 5]], [0, h(24), 1800, [0, 6]],
    ] as Price[],
  })),
};
const canary: Venue = {
  slug: 'canary-swing', name: 'Canary Swing Club', timezone: 'Atlantic/Canary', slotMinutes: 60, owner: 'owner@canary.test',
  maxAdvanceDays: 30, maxActiveBookings: 5, cancelNoticeHours: 2,
  hours: every([2, 3, 4, 5, 6, 0], [h(12), h(22)]), // closed on Mondays
  sims: [
    { name: 'Private room', kind: 'private', capacity: 6, perPlayer: true, prices: [[0, h(24), 1500]] },
    ...[1, 2, 3, 4].map((n) => ({
      name: `Shared P${n}`, kind: 'shared_seat' as const, capacity: 1,
      prices: [[0, h(24), 1000]] as Price[],
    })),
  ],
};

// SEED_OWNER=you@email makes that email the owner of both venues (for a test site)
const owner = process.env.SEED_OWNER?.trim().toLowerCase();
if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL_ADMIN!).hostname) && (!owner || process.env.TEST_SITE !== 'si')) {
  // So that invented venues never reach the database of real clubs by mistake
  throw new Error('Outside your computer, sample data is for a test site only: TEST_SITE=si SEED_OWNER=you@email');
}

const client = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
await client.connect();
const db = drizzle(client, { schema: s });

await db.transaction(async (tx) => {
  for (const v of [north, canary]) {
    if ((await tx.select().from(s.venue).where(eq(s.venue.slug, v.slug))).length) continue;
    const [{ id: venueId }] = await tx.insert(s.venue)
      .values({
        slug: v.slug, name: v.name, timezone: v.timezone, slotMinutes: v.slotMinutes,
        maxAdvanceDays: v.maxAdvanceDays, maxActiveBookings: v.maxActiveBookings, cancelNoticeHours: v.cancelNoticeHours,
      })
      .returning({ id: s.venue.id });
    await tx.insert(s.openingHours).values(
      Object.entries(v.hours).map(([weekday, [opensMin, closesMin]]) => ({ venueId, weekday: Number(weekday), opensMin, closesMin })),
    );
    for (const [sortOrder, sim] of v.sims.entries()) {
      const [{ id: resourceId }] = await tx.insert(s.resource)
        .values({
          venueId, name: sim.name, kind: sim.kind, capacity: sim.capacity, sortOrder,
          priceMode: sim.perPlayer ? 'per_player' : 'per_resource',
        })
        .returning({ id: s.resource.id });
      await tx.insert(s.priceRule).values(
        sim.prices.map(([fromMin, toMin, centsPerSlot, weekdays]) => ({ venueId, resourceId, fromMin, toMin, centsPerSlot, weekdays })),
      );
    }
    const email = owner ?? v.owner;
    await tx.insert(s.user).values({ id: `seed-${v.slug}`, name: owner ? 'Owner' : `Owner of ${v.name}`, email, emailVerified: true }).onConflictDoNothing();
    const [{ id: userId }] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
    await tx.insert(s.venueMember).values({ venueId, userId, role: 'owner' });
  }
});
// Sample offers (added even if the venues already existed)
const [first] = await db.select().from(s.venue).where(eq(s.venue.slug, north.slug));
if (!(await db.select().from(s.creditPack).where(eq(s.creditPack.venueId, first.id))).length) {
  const covered = (await db.select().from(s.resource).where(eq(s.resource.venueId, first.id)))
    .filter((r) => r.name === 'Simulator 1' || r.name === 'Simulator 3');
  await db.insert(s.creditPack).values({
    venueId: first.id, name: 'Pack 200', priceCents: 12000, creditCents: 20000, validDays: 365, resourceIds: covered.map((r) => r.id),
  });
  await db.insert(s.discountCode).values({ venueId: first.id, code: 'WELCOME', percent: 10 }).onConflictDoNothing();
}
if (!(await db.select().from(s.membershipPlan).where(eq(s.membershipPlan.venueId, first.id))).length) {
  const two = (await db.select().from(s.resource).where(eq(s.resource.venueId, first.id)))
    .filter((r) => r.name === 'Simulator 2' || r.name === 'Simulator 3');
  await db.insert(s.membershipPlan).values([
    { venueId: first.id, name: 'Club', priceCents: 4900, includedMinutes: 240, resourceIds: two.map((r) => r.id), discountPercent: 20, guestCentsPerHour: 800 },
    // Free Monday to Friday at midday: an allowance that never runs out
    { venueId: first.id, name: 'Off-peak', priceCents: 2900, includedMinutes: 6000, weekdays: [1, 2, 3, 4, 5], fromMin: h(12), toMin: h(16) },
  ]);
}
if (!(await db.select().from(s.event).where(eq(s.event.venueId, first.id))).length) {
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  // Those that use a simulator are created from Manage, which checks for clashes
  await db.insert(s.event).values([
    { venueId: first.id, name: 'Course tournament', description: 'In pairs, 18 holes.', priceCents: 9000, capacity: 12, perSignup: 2, location: 'Golf course (off site)', startDay: inDays(30), startMin: h(9), endMin: h(14) },
    { venueId: first.id, name: "Members' putting clinic", priceCents: 0, capacity: 8, membersOnly: true, startDay: inDays(14), startMin: h(19), endMin: h(20) },
  ]);
}
if (!(await db.select().from(s.addon).where(eq(s.addon.venueId, first.id))).length) {
  await db.insert(s.addon).values([{ venueId: first.id, name: 'Club hire', priceCents: 800 }, { venueId: first.id, name: 'Glove', priceCents: 300 }]);
}
await client.end();
console.log('Sample data loaded');
