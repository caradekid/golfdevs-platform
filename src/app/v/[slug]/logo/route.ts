import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { venue, venueLogo } from '@/db/schema';
import { withVenue } from '@/db/tenant';

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const [v] = await db.select({ id: venue.id }).from(venue).where(eq(venue.slug, (await params).slug));
  const [logo] = v ? await withVenue(v.id, (tx) => tx.select().from(venueLogo).where(eq(venueLogo.venueId, v.id))) : [];
  if (!logo) return new Response('No logo', { status: 404 });
  // The address carries the version, so it can be kept for a long time
  return new Response(Buffer.from(logo.data, 'base64'), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
}
