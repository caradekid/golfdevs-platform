import { BookingError } from '@/lib/bookings';
import { getT } from '@/lib/i18n/server';
import { exportCsv } from '@/lib/analytics';
import { currentUser, venueBySlug } from '@/lib/venue';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const venue = await venueBySlug(slug);
  const user = await currentUser();
  if (!user) return new Response((await getT())('Please sign in'), { status: 401 });
  const query = new URL(request.url).searchParams;
  const kind = query.get('type') === 'bookings' ? 'bookings' : 'movements';
  try {
    const { month, text } = await exportCsv(venue, user.id, kind, query.get('month') ?? undefined);
    return new Response(text, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slug}-${kind}-${month}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof BookingError) return new Response((await getT())(error.english, error.vars), { status: 403 });
    throw error;
  }
}
