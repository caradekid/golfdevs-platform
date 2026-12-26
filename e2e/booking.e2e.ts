import { expect, test, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { inArray, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { auditLog, booking, clientNote, openingHours, payment, priceRule, resource, user, venue, venueMember, verification } from '../src/db/schema';

// The journeys a venue lives on, clicked through in a real browser.
const slug = 'e2e-club';
const player = 'player@e2e.test';
const boss = 'owner@e2e.test';
const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() + 86_400_000));
const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const db = () => drizzle(admin);

async function wipe() {
  const [old] = await db().select().from(venue).where(eq(venue.slug, slug));
  if (old) {
    const booked = await db().select({ id: booking.userId }).from(booking).where(eq(booking.venueId, old.id));
    const moneyEntries = 'delete from money_entry where venue_id = $1';
    await admin.query(moneyEntries, [old.id]);
    for (const table of [auditLog, payment, booking, clientNote, venueMember, openingHours, priceRule, resource]) {
      await db().delete(table).where(eq(table.venueId, old.id));
    }
    await db().delete(venue).where(eq(venue.id, old.id));
    if (booked.length) await db().delete(user).where(inArray(user.id, booked.map((b) => b.id)));
  }
  await db().delete(user).where(inArray(user.email, [player, boss]));
}

test.beforeAll(async () => {
  await admin.connect();
  await wipe();
  const [club] = await db().insert(venue).values({ slug, name: 'E2E Club', timezone: 'Europe/Madrid', slotMinutes: 60, maxAdvanceDays: 14, maxActiveBookings: 9, payAtVenue: true }).returning();
  const [sim] = await db().insert(resource).values({ venueId: club.id, name: 'Bay 1', kind: 'private', capacity: 4, sortOrder: 0 }).returning();
  await db().insert(priceRule).values({ venueId: club.id, resourceId: sim.id, fromMin: 0, toMin: 1440, centsPerSlot: 2000 });
  await db().insert(openingHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ venueId: club.id, weekday, opensMin: 600, closesMin: 1320 })));
  const id = randomUUID();
  await db().insert(user).values({ id, name: 'E2E Owner', email: boss });
  await db().insert(venueMember).values({ venueId: club.id, userId: id, role: 'owner' });
});

test.afterAll(async () => {
  await wipe();
  await admin.end();
});

/** Signs in through a real sign-in link, written straight to the database as the app stores it (hashed). */
async function signIn(page: Page, email: string) {
  const token = randomUUID().replaceAll('-', '');
  await db().insert(verification).values({
    id: randomUUID(), identifier: `magic-link:${createHash('sha256').update(token).digest('base64url')}`,
    value: JSON.stringify({ type: 'magic-link', email }), expiresAt: new Date(Date.now() + 300_000),
  });
  await page.goto(`/api/auth/magic-link/verify?token=${token}&callbackURL=/v/${slug}`);
  await expect(page).toHaveURL(new RegExp(`/v/${slug}$`));
}

test('a player books a time and owes it at the venue', async ({ page }) => {
  await signIn(page, player);
  await page.goto(`/v/${slug}?day=${tomorrow}`);
  await page.getByRole('button', { name: /^Bay 1, 10:00/ }).click();
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await expect(page).toHaveURL(/my-bookings/);
  await expect(page.getByText('€20.00 to pay at the venue')).toBeVisible();
});

test('the team books someone who phones and takes their money', async ({ page }) => {
  await signIn(page, boss);
  await page.goto(`/v/${slug}/manage?day=${tomorrow}&new=any`);
  await page.getByRole('textbox', { name: 'Name' }).fill('Phone Caller');
  await page.getByRole('combobox', { name: 'Time' }).selectOption({ label: '12:00' });
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await page.getByRole('link', { name: /Phone Caller/ }).click();
  const sheet = page.getByRole('region', { name: 'Booking' });
  await sheet.getByRole('button', { name: 'Mark as paid at venue' }).click();
  await expect(sheet.getByText(/^paid at venue$/i)).toBeVisible();
  // Someone who never typed a name still shows in the calendar
  await expect(page.getByRole('link', { name: new RegExp(player) })).toBeVisible();
});

test('the history reads in the team’s language', async ({ page, context }) => {
  await signIn(page, boss);
  await context.addCookies([{ name: 'locale', value: 'es', url: page.url() }]);
  await page.goto(`/v/${slug}/manage/history`);
  await expect(page.getByText('Reserva creada').first()).toBeVisible();
  await expect(page.getByText('Cobrado en el local').first()).toBeVisible();
  await expect(page.getByText(/Booking created|Collected at the venue/)).toHaveCount(0);
});
