'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { deleteAccount } from '@/lib/account';
import { disconnect } from '@/lib/apps';
import { BookingError } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { currentUser } from '@/lib/venue';
import { blockerText } from './blockers';

export type State = { error?: string };

export async function remove(_prev: State, form: FormData): Promise<State> {
  const user = await currentUser();
  if (!user) redirect('/sign-in?back=/account');
  try {
    await deleteAccount(user.id, form.get('credit') === 'yes');
  } catch (error) {
    if (error instanceof BookingError) {
      const t = await getT();
      return { error: error.vars ? t(error.english, error.vars) : blockerText(t, error.english) };
    }
    throw error;
  }
  // The session is gone from the database; remove the cookie too
  const jar = await cookies();
  for (const c of jar.getAll()) if (c.name.includes('better-auth')) jar.delete(c.name);
  redirect('/?deleted=1');
}

export async function unlink(clientId: string) {
  const user = await currentUser();
  if (!user) redirect('/sign-in?back=/account');
  await disconnect(user.id, clientId);
  revalidatePath('/account');
}
