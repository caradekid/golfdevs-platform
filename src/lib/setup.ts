/** What a venue still has to fill in before showing its booking link around. */
import { eq } from 'drizzle-orm';
import { booking, venueLogo, venuePhoto } from '@/db/schema';
import { withVenue } from '@/db/tenant';
import type { Venue } from './bookings';

export async function setupSteps(v: Venue) {
  const has = await withVenue(v.id, async (tx) => ({
    logo: (await tx.select({ id: venueLogo.venueId }).from(venueLogo).where(eq(venueLogo.venueId, v.id))).length > 0,
    photo: (await tx.select({ id: venuePhoto.venueId }).from(venuePhoto).where(eq(venuePhoto.venueId, v.id))).length > 0,
    booking: (await tx.select({ id: booking.id }).from(booking).limit(1)).length > 0,
  }));
  return [
    { id: 'logo' as const, done: has.logo },
    { id: 'photo' as const, done: has.photo },
    { id: 'address' as const, done: !!v.address },
    { id: 'business' as const, done: !!(v.legalName && v.taxId && v.contactEmail) },
    { id: 'booking' as const, done: has.booking },
  ];
}
