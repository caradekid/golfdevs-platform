import { asc } from 'drizzle-orm';
import { resource } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { db } from '@/db/client';
import { venue } from '@/db/schema';
import { auth } from './auth';

export async function venueBySlug(slug: string) {
  const [found] = await db.select().from(venue).where(eq(venue.slug, slug));
  if (!found) notFound();
  return found;
}

export const currentUser = async () => (await auth.api.getSession({ headers: await headers() }))?.user;

/** Names of the active simulators, to show on public pages. */
export const publicResources = (v: { id: string }) =>
  withVenue(v.id, (tx) => tx.select({ id: resource.id, name: resource.name }).from(resource).where(eq(resource.active, true)).orderBy(asc(resource.sortOrder)));
