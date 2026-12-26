'use server';

import { revalidatePath } from 'next/cache';
import { BookingError } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { savePicture } from '@/lib/staff';
import { staffContext } from '../context';

export async function changePicture(slug: string, kind: 'photo' | 'logo', data: string | null): Promise<{ error?: string }> {
  const t = await getT();
  const { venue, user } = await staffContext(slug);
  try {
    await savePicture(venue, user.id, kind === 'logo' ? 'logo' : 'photo', data);
  } catch (error) {
    if (error instanceof BookingError) return { error: t(error.english, error.vars) };
    throw error;
  }
  revalidatePath(`/v/${slug}`, 'layout');
  return {};
}
