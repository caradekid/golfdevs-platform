'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { useT } from '@/lib/i18n/client';

const ARROW = 'hidden size-9 flex-none cursor-pointer items-center justify-center rounded-full border bg-background hover:border-foreground sm:flex';

/** The day strip scrolls to the chosen day by itself; with a mouse, the arrows move it. */
export default function DayNav({ day, children }: { day: string; children: React.ReactNode }) {
  const t = useT();
  const strip = useRef<HTMLElement | null>(null);
  const move = (side: 1 | -1) => strip.current?.scrollBy({ left: side * strip.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div className="flex items-center gap-2">
      <button type="button" data-slot="earlier" className={ARROW} aria-label={t('Earlier days')} onClick={() => move(-1)}><ChevronLeft aria-hidden className="size-4" /></button>
      <nav
        key={day} aria-label={t('Day')} className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        ref={(nav) => {
          strip.current = nav;
          const current = nav?.querySelector<HTMLElement>('[aria-current="date"]');
          if (nav && current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.clientWidth) / 2;
        }}
      >
        {children}
      </nav>
      <button type="button" data-slot="later" className={ARROW} aria-label={t('Later days')} onClick={() => move(1)}><ChevronRight aria-hidden className="size-4" /></button>
    </div>
  );
}
