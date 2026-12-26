import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getT } from '@/lib/i18n/server';
import { venueBySlug } from '@/lib/venue';

/** Who runs this venue, as Spanish law asks a business to say. */
export default async function Legal({ params }: { params: Promise<{ slug: string }> }) {
  const venue = await venueBySlug((await params).slug);
  if (!venue.legalName) notFound();
  const t = await getT();
  const rows = [
    [t('Business name'), venue.legalName], [t('Tax ID'), venue.taxId], [t('Registered address'), venue.legalAddress ?? venue.address], [t('Email'), venue.contactEmail],
  ].filter(([, value]) => value);
  return (
    <div className="flex flex-col gap-4">
      <h2 className="!m-0">{t('Legal details')}</h2>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="m-0 break-words">{value}</dd></div>)}
      </dl>
      <p className="m-0">{t('This business is responsible for your bookings and your data here.')}</p>
      <p className="m-0 flex gap-4"><Link href="/privacy">{t('Privacy')}</Link><Link href="/terms">{t('Terms')}</Link></p>
    </div>
  );
}
