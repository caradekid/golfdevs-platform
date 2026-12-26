import { createHash } from 'node:crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { attempt } from '@/db/schema';

export const WINDOW_MINUTES = 10;

/** Counts an attempt and says whether it fits. The key is stored hashed: no emails or IP addresses are kept here. */
export function allow(key: string, max: number, now = new Date()) {
  const hash = createHash('sha256').update(key.toLowerCase()).digest('hex');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${hash}))`);
    await tx.delete(attempt).where(lt(attempt.at, new Date(now.getTime() - WINDOW_MINUTES * 60_000)));
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(attempt).where(and(eq(attempt.key, hash)));
    if (count >= max) return false;
    await tx.insert(attempt).values({ key: hash, at: now });
    return true;
  });
}

/** Each venue picks its discount codes and they can be guessed: each visitor gets limited tries. */
export const allowCode = (headers: Headers) => allow(`code:${headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local'}`, 30);
export const TOO_MANY_CODES = 'Too many code attempts: wait a few minutes';

/**
 * Sign-in links. The visitor is counted first, then the visitor for that address: asking from one place cannot lock
 * the owner of an address out. The wider limit per address still stops a flood from many places.
 */
export async function allowSignInLink(email: string, ip: string | undefined, now = new Date()) {
  const from = ip || 'local';
  return (await allow(`ip:${from}`, 30, now)) && (await allow(`email:${email}:${from}`, 5, now)) && (await allow(`email:${email}`, 20, now));
}
