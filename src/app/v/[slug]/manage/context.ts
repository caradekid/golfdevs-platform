import { notFound, redirect } from 'next/navigation';
import { roleOf } from '@/lib/staff';
import { currentUser, venueBySlug } from '@/lib/venue';

/** For pages and actions: requires a session and team membership. Each operation checks the role again. */
export async function staffContext(slug: string) {
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) redirect(`/sign-in?back=/v/${slug}/manage`);
  const role = await roleOf(venue, user.id);
  if (!role) notFound();
  return { venue, user, role };
}
