'use server';

import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { db } from '@/db/client';
import { user } from '@/db/schema';
import { currentUser } from '@/lib/venue';
import { COOKIE, isLocale } from '.';

/** Remembers the language in this browser and, when signed in, on the account, for emails. */
export async function setLocale(locale: string) {
  if (!isLocale(locale)) return;
  (await cookies()).set(COOKIE, locale, { maxAge: 31_536_000, sameSite: 'lax', path: '/' });
  const me = await currentUser();
  if (me) await db.update(user).set({ locale }).where(eq(user.id, me.id));
  revalidatePath('/', 'layout');
}
