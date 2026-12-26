import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { db } from './client';

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const assistant = new AsyncLocalStorage<string>();

/** Anything written to the history inside `work` is marked as done by that assistant. */
export const asAssistant = <T>(name: string, work: () => Promise<T>) => assistant.run(name, work);

/** The only way to read or write a venue's data: sets the venue for RLS inside a transaction. */
export function withVenue<T>(venueId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.venue_id', ${venueId}, true)`);
    const via = assistant.getStore();
    if (via) await tx.execute(sql`select set_config('app.via', ${via}, true)`);
    return work(tx);
  });
}
