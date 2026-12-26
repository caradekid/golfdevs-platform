import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '@/db/schema';

/** Apps a person has given permission to. */
export const connectedApps = (userId: string) =>
  db.select({ clientId: oauthConsent.clientId, name: oauthClient.name, scopes: oauthConsent.scopes, since: oauthConsent.createdAt })
    .from(oauthConsent).innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId)).where(eq(oauthConsent.userId, userId));

/** What the person allows an app today; null if nothing. */
export async function consentFor(userId: string, clientId: string) {
  const [row] = await db.select({ scopes: oauthConsent.scopes, name: oauthClient.name }).from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));
  return row ?? null;
}

/** Removing permission cuts off at once: the MCP route checks it on every request. */
export async function disconnect(userId: string, clientId: string) {
  await db.transaction(async (tx) => {
    for (const table of [oauthAccessToken, oauthRefreshToken, oauthConsent]) {
      await tx.delete(table).where(and(eq(table.userId, userId), eq(table.clientId, clientId)));
    }
  });
}
