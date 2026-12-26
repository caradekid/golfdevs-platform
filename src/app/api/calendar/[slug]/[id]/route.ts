import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { booking, resource, venue } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import { icsFile, validSignature } from '@/lib/calendar';
import { pickLocale, translator } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

const missing = () => new Response('This booking is no longer on the calendar.', { status: 404 });

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!validSignature(id, new URL(request.url).searchParams.get('k') ?? '')) return missing();
  const [v] = await db.select().from(venue).where(eq(venue.slug, slug));
  if (!v) return missing();
  const [found] = await withVenue(v.id, (tx) => tx
    .select({ startsAt: booking.startsAt, endsAt: booking.endsAt, simulator: resource.name })
    .from(booking).innerJoin(resource, eq(resource.id, booking.resourceId))
    .where(and(eq(booking.id, id), eq(booking.status, 'confirmed'))));
  if (!found) return missing();
  const file = icsFile({ id, title: translator(pickLocale(new URL(request.url).searchParams.get('l'), null))('Golf at {venue}', { venue: v.name }), place: `${v.name} · ${found.simulator}`, startsAt: found.startsAt, endsAt: found.endsAt });
  return new Response(file, {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="booking.ics"', 'cache-control': 'private, no-store' },
  });
}
