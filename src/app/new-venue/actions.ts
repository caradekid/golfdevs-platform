'use server';

import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { safeMail } from '@/lib/notify';
import { createVenue } from '@/lib/platform';
import { currentUser } from '@/lib/venue';

const minutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};

export async function create(_: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const user = await currentUser();
  if (!user) redirect('/sign-in?back=/new-venue');
  const text = (key: string) => String(form.get(key) ?? '');
  let next: string;
  try {
    const { venue, owner } = await createVenue(user, {
      name: text('name'), timezone: text('timezone'), ownerEmail: text('owner'),
      // "00:00" as closing time means midnight
      opensMin: minutes(text('from')), closesMin: minutes(text('to')) || 1440,
      closedDays: form.getAll('closed').map(Number),
      simulators: Number(text('simulators')), capacity: Number(text('capacity')), slotMinutes: Number(text('slot')),
      hourCents: Math.round(Number(text('price').replace(',', '.') || NaN) * 100),
    });
    const url = `${process.env.BETTER_AUTH_URL}/v/${venue.slug}`;
    if (owner.id !== user.id) {
      await safeMail(owner.email, (t) => ({
        subject: t('{venue} is now set up', { venue: venue.name }),
        venue: venue.name, title: t('{venue} is ready', { venue: venue.name }), text: [t('Sign in with this email address to manage it.')],
        rows: [{ label: t('Your players book at'), value: url }], button: { label: t('Manage my venue'), url: `${url}/manage` },
      }));
    }
    next = owner.id === user.id ? `/v/${venue.slug}/manage/settings` : `/v/${venue.slug}`;
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  redirect(next);
}
