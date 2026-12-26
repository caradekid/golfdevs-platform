import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { venue, venuePhoto } from '@/db/schema';
import { withVenue } from '@/db/tenant';

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const [v] = await db.select({ id: venue.id }).from(venue).where(eq(venue.slug, (await params).slug));
  const [photo] = v ? await withVenue(v.id, (tx) => tx.select().from(venuePhoto).where(eq(venuePhoto.venueId, v.id))) : [];
  if (!photo) return new Response('No photo', { status: 404 });
  // The address carries the version, so it can be kept for a long time
  return new Response(Buffer.from(photo.data, 'base64'), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
}
