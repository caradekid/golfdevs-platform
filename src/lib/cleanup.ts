import { lt } from 'drizzle-orm';
import { db } from '@/db/client';
import { attempt, proposal, venue, oauthAccessToken, oauthClientAssertion, oauthRefreshToken, session, verification } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { lapsed } from './mcp-write';
import { WINDOW_MINUTES } from './throttle';

/** Deletes what has expired and serves no purpose: sessions, sign-in links, app permissions, attempts and proposals nobody answered. */
export async function cleanUp(now = new Date()) {
  for (const table of [session, verification, oauthAccessToken, oauthRefreshToken, oauthClientAssertion]) {
    await db.delete(table).where(lt(table.expiresAt, now));
  }
  await db.delete(attempt).where(lt(attempt.at, new Date(now.getTime() - WINDOW_MINUTES * 60_000)));
  for (const { id } of await db.select({ id: venue.id }).from(venue)) {
    await withVenue(id, (tx) => tx.delete(proposal).where(lt(proposal.createdAt, lapsed(now))));
  }
}
