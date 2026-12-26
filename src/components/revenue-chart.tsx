'use client';

import { useState } from 'react';
import { useT } from '@/lib/i18n/client';
import { dayLabel, euros } from '@/lib/time';

type Props = { first: string; days: number; current: number[]; previous: number[]; name: string; previousName: string };

/** Running total of the month (solid) against the month before (grey), on one scale. */
export default function RevenueChart({ first, days, current, previous, name, previousName }: Props) {
  const t = useT();
  const [picked, setPicked] = useState<number | null>(null);
  const span = Math.max(days, previous.length) - 1;
  const top = Math.max(1, ...current, ...previous);
  const bottom = Math.min(0, ...current, ...previous);
  const x = (i: number) => (i / span) * 100;
  const y = (cents: number) => 100 - ((cents - bottom) / (top - bottom)) * 96;
  const path = (values: number[]) => values.map((v, i) => (i
    ? `C${x(i - 0.5)} ${y(values[i - 1])} ${x(i - 0.5)} ${y(v)} ${x(i)} ${y(v)}`
    : `M${x(0)} ${y(v)}`)).join('');
  const last = current.length - 1;
  const at = Math.min(picked ?? last, last);
  const date = (i: number) => dayLabel(`${first.slice(0, 8)}${String(i + 1).padStart(2, '0')}`, { day: 'numeric', month: 'long' }, t.locale);
  const pick = (i: number) => setPicked(Math.max(0, Math.min(last, i)));

  return (
    <figure className="m-0 w-full">
      <div
        className="relative h-48 w-full touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-60"
        role="slider" tabIndex={0} aria-label={t('Revenue by day')} aria-valuemin={1} aria-valuemax={last + 1} aria-valuenow={at + 1}
        aria-valuetext={`${date(at)}, ${euros(current[at], t.locale)}`}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); pick(Math.round(((e.clientX - r.left) / r.width) * span)); }}
        onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); pick(Math.round(((e.clientX - r.left) / r.width) * span)); }}
        onPointerLeave={() => setPicked(null)}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); pick(at + (e.key === 'ArrowLeft' ? -1 : 1)); } }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
          <path d={`${path(current)}L${x(last)} ${y(bottom)}L0 ${y(bottom)}Z`} fill="var(--ring)" opacity="0.08" />
          <path d={path(previous)} fill="none" stroke="#b7beca" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          <path d={path(current)} fill="none" stroke="var(--ring)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {picked !== null && <line x1={x(at)} x2={x(at)} y1="0" y2="100" stroke="var(--muted-foreground)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        </svg>
        <span aria-hidden className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-background bg-ring" style={{ left: `${x(at)}%`, top: `${y(current[at])}%` }} />
        {picked !== null && (
          <span aria-hidden className="pointer-events-none absolute top-0 rounded-lg bg-foreground px-3 py-1.5 text-xs whitespace-nowrap text-background" style={{ left: `${x(at)}%`, transform: `translateX(-${x(at)}%)` }}>
            {date(at)}<strong className="block text-sm tabular-nums">{euros(current[at], t.locale)}</strong>
            {previous[at] !== undefined && <span className="block tabular-nums opacity-70">{previousName} {euros(previous[at], t.locale)}</span>}
          </span>
        )}
      </div>
      <figcaption className="mt-2 flex gap-5 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5 first-letter:uppercase"><i className="h-0.5 w-3.5 rounded bg-ring" />{name}</span>
        <span className="flex items-center gap-1.5"><i className="h-0.5 w-3.5 rounded bg-[#b7beca]" />{previousName}</span>
      </figcaption>
    </figure>
  );
}
