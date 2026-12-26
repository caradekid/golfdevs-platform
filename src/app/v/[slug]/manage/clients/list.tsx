'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import Pending from '@/components/pending';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';

export type Row = { id: string; name: string; email: string; phone?: string; next?: string; plan?: string; owes?: string };
export type Filter = { label: string; href: string; on: boolean };

const PAGE = 20;
const grid = 'grid grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-4 px-2';
const wide = 'md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_1rem]';
const wideOwing = 'md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_6rem_1rem]';

/** The search stays in the page, so names and emails never end up in an address or a server log. */
export default function List({ rows, filters, keep, total, selected }: { rows: Row[]; filters: Filter[]; keep: string; total: number; selected?: string }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const hits = rows.filter((r) => `${r.name} ${r.email} ${r.phone ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));

  const owing = rows.some((r) => r.owes);
  const columns = `${grid} ${owing ? wideOwing : wide}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" className="w-full md:w-80" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by name, email or mobile')} aria-label={t('Search by name, email or mobile')} />
        {filters.map((f) => (
          <Link key={f.href} href={f.href} aria-current={f.on ? 'page' : undefined} scroll={false}
            className={`flex min-h-10 items-center rounded-xl border px-4 text-sm no-underline ${f.on ? 'border-primary bg-accent text-accent-foreground' : 'border-input text-foreground hover:bg-muted'}`}>
            {f.label}<Pending />
          </Link>
        ))}
      </div>
      <div className={hits.length ? 'panel !px-3 !py-2' : undefined}>
        {hits.length > 0 && <div aria-hidden className={`${columns} hidden border-b py-2 text-[13px] text-muted-foreground md:grid`}>
          <span>{t('Client')}</span><span>{t('Next booking')}</span><span>{t('Subscription')}</span>{owing && <span className="text-right">{t('Owes')}</span>}
        </div>}
        {hits.slice(0, shown).map((r) => (
          <Link key={r.id} href={`?${keep}client=${encodeURIComponent(r.id)}`} scroll={false}
            className={`${columns} border-b py-3 text-sm last:border-b-0 text-foreground no-underline ${r.id === selected ? 'bg-accent' : 'hover:bg-muted'}`}>
            <span className="min-w-0"><strong className="block truncate">{r.name}</strong>{r.email && r.email !== r.name && <span className="block truncate text-muted-foreground">{r.email}</span>}</span>
            <span className="hidden first-letter:uppercase md:block">{r.next}</span>
            <span className="hidden md:block">{r.plan}</span>
            {/* On a phone the empty cell keeps the arrow in its place */}
            <span className={`text-right font-semibold text-destructive ${owing ? '' : 'md:hidden'}`}>{r.owes && <><span className="sr-only">{t('Owes')} </span>{r.owes}</>}</span>
            <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
      {hits.length === 0 && <p className="text-muted-foreground">{total ? t('No client matches.') : t('No clients yet.')}</p>}
      {hits.length > shown && <Button type="button" variant="outline" className="h-10 self-start rounded-xl px-4" onClick={() => setShown(shown + PAGE)}>{t('Show more')}</Button>}
    </div>
  );
}
