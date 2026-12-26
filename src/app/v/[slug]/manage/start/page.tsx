import { Check, ChevronRight, Circle } from 'lucide-react';
import Link from 'next/link';
import { toDataURL } from 'qrcode';
import { getT } from '@/lib/i18n/server';
import { venueUrl } from '@/lib/notify';
import { setupSteps } from '@/lib/setup';
import { staffContext } from '../context';
import Copy from '../assistant/copy';
import { PageHead, Panel } from '../ui';

export default async function Start({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, role } = await staffContext(slug);
  const t = await getT();
  const base = `/v/${slug}/manage`;
  const steps = role === 'owner' ? await setupSteps(venue) : [];
  const pending = steps.some((s) => !s.done);
  const text = {
    logo: [t('Add your logo'), `${base}/settings`],
    photo: [t('Add a photo of the venue'), `${base}/settings`],
    address: [t('Add your address'), `${base}/settings`],
    business: [t('Add your business details'), `${base}/settings`],
    booking: [t('Make a test booking'), base],
  } as const;
  const url = venueUrl(venue);
  // Big enough to print for the counter
  const qr = await toDataURL(url, { width: 1024, margin: 2 });
  const snippet = `<a href="${url}">${t('Book')}</a>`;
  return (
    <>
      <PageHead title={pending ? t('Set up') : t('Booking link')} />
      <div className="modules">
        {pending && (
          <Panel>
            {steps.map((s) => (
              <Link key={s.id} href={text[s.id][1]} className={`line ${s.done ? 'muted' : ''}`}>
                {s.done ? <Check aria-label={t('Done')} className="size-4 flex-none" /> : <Circle aria-label={t('Pending')} className="size-4 flex-none text-muted-foreground" />}
                <span className="min-w-0 flex-1">{text[s.id][0]}</span>
                <ChevronRight aria-hidden className="size-4 flex-none text-muted-foreground" />
              </Link>
            ))}
          </Panel>
        )}
        <div className="flex flex-col gap-4">
        <Panel title={pending ? t('Booking link') : undefined}>
          <div className="flex flex-col gap-3 py-2">
            <p className="m-0">{t('Send it to your players, or add it as the booking link in your Google Business profile.')}</p>
            <code className="block w-full rounded-xl bg-muted px-4 py-3 text-sm break-all select-all">{url}</code>
            <Copy text={url} label={t('Copy link')} />
            <div className="flex items-center gap-4">
              {/* Drawn on the server, nothing to load */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={t('QR code of the booking link')} width={128} height={128} />
              <a className="btn" href={qr} download={`${slug}-qr.png`}>{t('Download QR')}</a>
            </div>
          </div>
        </Panel>
        <Panel title={t('Button for your website')}>
          <div className="flex flex-col gap-3 py-2">
            <code className="block w-full rounded-xl bg-muted px-4 py-3 text-sm break-all select-all">{snippet}</code>
            <Copy text={snippet} label={t('Copy code')} secondary />
          </div>
        </Panel>
        </div>
      </div>
    </>
  );
}
