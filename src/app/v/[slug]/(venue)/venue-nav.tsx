'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Pending from '@/components/pending';
import { useT } from '@/lib/i18n/client';

/** What the venue offers, always in sight. */
export default function VenueTabs({ slug, packs }: { slug: string; packs: boolean }) {
  const t = useT();
  const path = usePathname();
  const tabs = [
    { href: `/v/${slug}`, label: t('Book') },
    { href: `/v/${slug}/events`, label: t('Events and lessons') },
    { href: `/v/${slug}/members`, label: t('Subscriptions') },
    ...(packs ? [{ href: `/v/${slug}/credit`, label: t('Packs') }] : []),
  ];
  return (
    <nav aria-label={t('Sections')} className="flex gap-4 overflow-x-auto [scrollbar-width:none] sm:gap-6 [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <Link
          key={tab.href} href={tab.href} aria-current={tab.href === path ? 'page' : undefined}
          className="relative flex-none border-b-2 border-transparent py-3 text-sm font-medium text-muted-foreground no-underline hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
        >
          {tab.label}
          <Pending />
        </Link>
      ))}
    </nav>
  );
}
