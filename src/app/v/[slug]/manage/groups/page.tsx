import { redirect } from 'next/navigation';

/** Group and weekly bookings are now made from the calendar. */
export default async function Groups({ params }: { params: Promise<{ slug: string }> }) {
  redirect(`/v/${(await params).slug}/manage?series=1`);
}
