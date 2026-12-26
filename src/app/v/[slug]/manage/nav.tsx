'use client';

import { CalendarDays, CalendarOff, CircleUserRound, ClipboardCheck, Contact, CreditCard, Receipt, ExternalLink, History, LayoutDashboard, Link2, ListChecks, Menu, Plug, Settings, Tag, Trophy, Users, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef } from 'react';
import { useT } from '@/lib/i18n/client';

const ICONS = { setup: ListChecks, link: Link2, approvals: ClipboardCheck, calendar: CalendarDays, till: Receipt, clients: Contact, closures: CalendarOff, subscriptions: CreditCard, history: History, dashboard: LayoutDashboard, integrations: Plug, settings: Settings, offers: Tag, events: Trophy, team: Users };
export type Item = { href: string; label: string; icon: keyof typeof ICONS; also?: string };

type Props = { brand: React.ReactNode; groups: Item[][]; site: string };

const row = 'flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium no-underline transition-colors focus-visible:outline-2 focus-visible:outline-white';

/** Every section in view: a column on the left, a drawer on small screens. */
export default function Nav({ brand, groups, site }: Props) {
  const t = useT();
  const path = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const account = `${site}/manage/account`;

  const list = (
    <nav aria-label={t('Menu')} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
      {groups.map((items) => (
        <div key={items[0].href} className="flex flex-col gap-0.5">
          {items.map((i) => {
            const Icon = ICONS[i.icon];
            // A section stays marked on its own pages
            const on = path === i.href || (!!i.also && (path === i.also || path.startsWith(`${i.href}/`)));
            return (
              <Link key={i.href} href={i.href} aria-current={on ? 'page' : undefined} onClick={() => drawer.current?.close()}
                className={`${row} text-primary-foreground ${on ? 'bg-white/20' : 'hover:bg-white/10'}`}>
                <Icon aria-hidden className="size-4 flex-none" />{i.label}
              </Link>
            );
          })}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-0.5">
        <Link href={account} aria-current={path === account ? 'page' : undefined} onClick={() => drawer.current?.close()}
          className={`${row} text-primary-foreground ${path === account ? 'bg-white/20' : 'hover:bg-white/10'}`}>
          <CircleUserRound aria-hidden className="size-4 flex-none" />{t('Your account')}
        </Link>
        <Link href={site} className={`${row} text-primary-foreground hover:bg-white/10`}>
          <ExternalLink aria-hidden className="size-4 flex-none" />{t('View venue page')}
        </Link>
      </div>
    </nav>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-5 bg-primary p-3 text-primary-foreground md:flex">{brand}{list}</aside>
      <header className="sticky top-0 z-20 flex items-center gap-3 bg-primary px-4 py-2 text-primary-foreground md:hidden">
        <button type="button" data-slot="menu" aria-label={t('Menu')} className="flex size-11 cursor-pointer items-center justify-center rounded-lg" onClick={() => drawer.current?.showModal()}>
          <Menu aria-hidden className="size-5" />
        </button>
        {brand}
      </header>
      <dialog ref={drawer} aria-label={t('Menu')} onClick={(e) => { if (e.target === drawer.current) drawer.current.close(); }}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-primary p-0 text-primary-foreground backdrop:bg-black/30 md:hidden">
        <div className="flex h-full flex-col gap-4 p-3">
          <div className="flex items-center justify-between gap-3">
            {brand}
            <button type="button" data-slot="close" aria-label={t('Close')} className="flex size-11 flex-none cursor-pointer items-center justify-center rounded-lg" onClick={() => drawer.current?.close()}>
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {list}
        </div>
      </dialog>
    </>
  );
}
