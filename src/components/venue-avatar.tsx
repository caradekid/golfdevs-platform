import { cn } from '@/lib/utils';

/** A venue's logo in a circle; its initial until it has one. */
export default function VenueAvatar({ slug, name, logo, className }: { slug: string; name: string; logo?: Date; className?: string }) {
  return logo
    // Served by this site and already small
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`/v/${slug}/logo?v=${logo.getTime()}`} alt="" className={cn('size-14 flex-none rounded-full border bg-white object-cover', className)} />
    : <span aria-hidden className={cn('flex size-14 flex-none items-center justify-center rounded-full bg-primary text-xl font-semibold text-primary-foreground', className)}>{name[0]}</span>;
}
