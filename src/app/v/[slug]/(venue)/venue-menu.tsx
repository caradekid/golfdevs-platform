'use client';

import { ChevronDown, CircleUserRound, Menu } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LANGUAGE_NAMES, LOCALES } from '@/lib/i18n';
import { setLocale } from '@/lib/i18n/actions';
import { useT } from '@/lib/i18n/client';

export default function VenueMenu({ links }: { links: { href: string; label: string }[] }) {
  const t = useT();
  const [, start] = useTransition();
  const [languages, setLanguages] = useState(false);
  return (
    <DropdownMenu onOpenChange={(open) => { if (!open) setLanguages(false); }}>
      <DropdownMenuTrigger aria-label={t('Menu')} className="flex h-11 cursor-pointer items-center gap-2 rounded-full border bg-background px-3 transition-shadow hover:shadow-md">
        <Menu className="size-4" />
        <CircleUserRound className="size-6 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
        {links.map((l) => (
          <DropdownMenuItem key={l.href} className="px-3 py-2.5" render={<Link href={l.href} className="text-foreground no-underline" />}>{l.label}</DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        {/* One line until asked for */}
        <DropdownMenuItem className="justify-between gap-3 px-3 py-2.5" closeOnClick={false} aria-expanded={languages} onClick={() => setLanguages(!languages)}>
          {t('Language')}
          <span className="flex items-center gap-1 text-muted-foreground">{LANGUAGE_NAMES[t.locale]}<ChevronDown aria-hidden className={`size-4 ${languages ? 'rotate-180' : ''}`} /></span>
        </DropdownMenuItem>
        {languages && (
          <DropdownMenuRadioGroup aria-label={t('Language')} value={t.locale} onValueChange={(next) => start(() => setLocale(next))}>
            {LOCALES.map((l) => <DropdownMenuRadioItem key={l} value={l} lang={l} closeOnClick className="px-3 py-2.5">{LANGUAGE_NAMES[l]}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
