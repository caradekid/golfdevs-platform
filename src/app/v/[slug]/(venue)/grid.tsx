'use client';

import { Bell, BellRing, Check, Loader2, Minus, Plus } from 'lucide-react';
import { useT } from '@/lib/i18n/client';
import { leave } from '@/lib/motion';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import type { Resource, Slot } from '@/lib/bookings';
import { bookingCents } from '@/lib/pricing';
import { dayLabel, euros, hhmm } from '@/lib/time';
import { cn } from '@/lib/utils';
import { confirmBooking, setWaiting } from '../actions';

type Props = {
  slug: string; day: string; slotMinutes: number; resources: Resource[];
  slots: Record<string, Slot[]>; signedIn: boolean; moving?: string; waits: number[]; payAtVenue: boolean;
};

const CELL: Record<Slot['state'], string> = {
  free: 'border-border bg-background text-foreground hover:border-foreground aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-primary-foreground',
  busy: 'border-transparent bg-muted text-xs text-muted-foreground',
  past: 'border-transparent text-muted-foreground/50',
  closed: 'border-transparent text-muted-foreground/50',
  mine: 'border-transparent bg-accent text-xs font-semibold text-accent-foreground',
};

export default function Grid({ slug, day, slotMinutes, resources, slots, signedIn, moving, waits, payAtVenue }: Props) {
  const t = useT();
  const [sel, setSel] = useState<{ id: string; starts: number[] }>({ id: '', starts: [] });
  const [players, setPlayers] = useState(1);
  const [state, action, pending] = useActionState(confirmBooking.bind(null, slug, moving), {});

  const sim = resources.find((r) => r.id === sel.id);
  // If the grid refreshed and a slot is no longer free, deselect it
  const starts = sel.starts.filter((m) => slots[sel.id]?.find((s) => s.startMin === m)?.state === 'free');
  const count = Math.min(players, sim?.capacity ?? 1);
  const chosen = starts.map((m) => slots[sel.id].find((s) => s.startMin === m)!);
  const total = bookingCents(chosen.map((s) => s.rule), { slotMinutes, players: count, perPlayer: sim?.priceMode === 'per_player' }) ?? 0;
  // With group pricing, what matters is each person’s share
  const each = count > 1 && chosen.some((s) => s.rule?.groups);

  // A full time: the only thing to do with it is wait for one of its slots
  const [full, setFull] = useState<number>();

  function press(id: string, m: number) {
    setFull(undefined);
    if (sel.id !== id) return setSel({ id, starts: [m] });
    let next: number[];
    // Removing an end shortens; removing the middle keeps only what came before
    if (starts.includes(m)) next = m === starts[0] ? starts.slice(1) : starts.filter((x) => x < m);
    else if (m === starts[0] - slotMinutes || m === starts.at(-1)! + slotMinutes) next = [...starts, m].sort((a, b) => a - b);
    else next = [m];
    setSel({ id: next.length ? id : '', starts: next });
  }

  // Past times are not shown
  const rows = slots[resources[0].id]
    .map((s, i) => ({ m: s.startMin, i }))
    .filter(({ i }) => resources.some((r) => slots[r.id][i].state !== 'past'));
  const fits = resources.length <= 6;
  // When every free slot costs the same, the price is said once and the slots stay clean
  const free = resources.flatMap((r) => slots[r.id].filter((s) => s.state === 'free').map((s) => ({ s, r })));
  const onePrice = free.length > 0 && free.every(({ s, r }) => s.cents === free[0].s.cents && !s.rule?.durations && !s.rule?.groups && r.priceMode !== 'per_player')
    ? free[0].s.cents : undefined;
  const corner = 'sticky left-0 bg-background pr-1 text-left';
  // Under the name, only what affects the choice: capacity if it differs, and how it is charged
  const sameSize = resources.every((r) => r.capacity === resources[0].capacity);
  const tables = (r: Resource) => {
    const duration = slots[r.id].some((s) => s.rule?.durations);
    const groups = slots[r.id].some((s) => s.rule?.groups);
    if (duration && groups) return t('by duration and players');
    if (duration) return t('by duration');
    return groups ? t('by players') : '';
  };
  const note = (r: Resource) => [
    r.kind === 'shared_seat' ? t('Shared seat') : !sameSize && t('Up to {count}', { count: r.capacity }),
    // Rate tables override the simulator’s "per player"
    tables(r) || (r.priceMode === 'per_player' && t('per player')),
  ].filter(Boolean).join(', ');

  if (!rows.length) return <p className="m-0 py-8 text-center text-muted-foreground">{t('No times left on this day. Pick another.')}</p>;

  return (
    <>
      {onePrice !== undefined && <p className="m-0 mb-1 text-sm">{t('{price} per {minutes} min', { price: euros(onePrice, t.locale), minutes: slotMinutes })}</p>}
      {/* On mobile part of the next column peeks in and fades: there is more to the right */}
      {/* A wide screen scrolls the whole page; otherwise the table scrolls on its own */}
      <div className={cn('fade-in -mx-1.5 max-h-dvh snap-x snap-proximity scroll-pl-16 overflow-auto [mask-image:linear-gradient(90deg,#000_calc(100%-24px),transparent)] md:[mask-image:none]', resources.length <= 4 && '[mask-image:none]', fits && 'md:max-h-none md:overflow-visible')}>
        <table className="w-full table-fixed border-separate border-spacing-x-1.5 border-spacing-y-1" style={{ minWidth: 48 + resources.length * 72 }}>
          <thead>
            <tr>
              <th className={cn(corner, 'top-0 z-30 w-12', fits && 'md:top-[45px]')}><span className="sr-only">{t('Time')}</span></th>
              {resources.map((r) => (
                <th key={r.id} scope="col" className={cn('sticky top-0 z-20 snap-start border-b bg-background py-3 text-center text-xs font-semibold sm:text-sm', fits && 'md:top-[45px]')}>
                  {r.name}
                  {note(r) && <span className="block text-xs font-normal text-muted-foreground">{note(r)}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ m, i }) => {
              const taken = resources.map((r) => slots[r.id][i].state);
              const canWait = !moving && taken.includes('busy') && !taken.includes('free') && !taken.includes('mine');
              return (
              <tr key={m}>
                <th scope="row" className={cn(corner, 'z-10 text-xs font-medium text-muted-foreground tabular-nums')}>{hhmm(m)}</th>
                {resources.map((r) => {
                  const slot = slots[r.id][i];
                  const label = { free: euros(slot.cents, t.locale), busy: t('Booked'), past: '—', mine: t('Yours'), closed: '—' }[slot.state];
                  const wait = canWait && slot.state === 'busy';
                  const onList = wait && waits.includes(m);
                  return (
                    <td key={r.id}>
                      <button
                        type="button"
                        data-slot="slot"
                        className={cn('h-12 w-full scroll-mt-20 scroll-ml-16 rounded-xl border text-sm tabular-nums transition-colors enabled:cursor-pointer', CELL[slot.state], slot.state === 'free' && onePrice !== undefined && 'border-primary/40', wait && 'border-border hover:border-foreground aria-pressed:border-primary')}
                        disabled={slot.state !== 'free' && !wait}
                        aria-pressed={wait ? full === m : sel.id === r.id && starts.includes(m)}
                        aria-label={`${r.name}, ${hhmm(m)}, ${slot.state === 'past' ? t('past') : onList ? t('On the list') : wait ? t('Booked, join the waiting list') : label}`}
                        onClick={(e) => {
                          if (wait) { setSel({ id: '', starts: [] }); setFull(full === m ? undefined : m); }
                          else press(r.id, m);
                          e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }}
                      >
                        {slot.state === 'free' && onePrice !== undefined ? (sel.id === r.id && starts.includes(m) && <Check aria-hidden className="mx-auto size-4" />) : wait ? <span className="inline-flex flex-col items-center gap-0.5 sm:flex-row sm:gap-1">{onList ? <BellRing aria-hidden className="size-3.5" /> : <Bell aria-hidden className="size-3.5" />}{onList ? t('On the list') : label}</span> : label}
                      </button>
                    </td>
                  );
                })}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {full !== undefined && (
        <WaitBar key={full} slug={slug} day={day} startMin={full} on={waits.includes(full)} signedIn={signedIn} close={() => setFull(undefined)} />
      )}

      {sim && starts.length > 0 && (
        <form className="rise sticky bottom-0 z-40 -mx-4 mt-3 border-t bg-background px-4 sm:-mx-6 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] sm:px-6" action={action}>
          <input type="hidden" name="resourceId" value={sim.id} />
          <input type="hidden" name="day" value={day} />
          <input type="hidden" name="startMin" value={starts[0]} />
          <input type="hidden" name="slots" value={starts.length} />
          <input type="hidden" name="players" value={count} />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div aria-live="polite" className="leading-snug">
              <span className="block text-xl font-semibold">
                {euros(total, t.locale)}
                {each && <span className="ml-2 text-sm font-normal text-muted-foreground">{t('{price} each', { price: euros(Math.round(total / count), t.locale) })}</span>}
              </span>
              <span className="block text-sm text-muted-foreground">
                {sim.name}, {dayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' }, t.locale)}, {hhmm(starts[0])}–{hhmm(starts.at(-1)! + slotMinutes)}
              </span>
              {payAtVenue && !moving && <span className="block text-sm text-muted-foreground">{t('Pay at the venue')}</span>}
              {state.error && <span className="block text-sm text-destructive">{state.error}</span>}
            </div>
            <div className="flex items-center gap-3">
              {sim.capacity > 1 && (
                <div role="group" aria-label={t('Players')} className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="icon-lg" className="size-11 rounded-full" aria-label={t('One player fewer')} disabled={count <= 1} onClick={() => setPlayers(count - 1)}><Minus /></Button>
                  <span className="min-w-20 text-center text-sm tabular-nums">{count === 1 ? t('1 player') : t('{count} players', { count })}</span>
                  <Button type="button" variant="outline" size="icon-lg" className="size-11 rounded-full" aria-label={t('One more player')} disabled={count >= sim.capacity} onClick={() => setPlayers(count + 1)}><Plus /></Button>
                </div>
              )}
              <Button type="button" variant="link" className="ml-auto text-foreground underline" onClick={async (e) => {
                const bar = e.currentTarget.closest('form');
                await leave([bar], () => ({ opacity: 0, transform: 'translateY(100%)' }));
                setSel({ id: '', starts: [] });
              }}>{t('Clear selection')}</Button>
            </div>
            {signedIn ? (
              <Button type="submit" className="h-12 rounded-xl px-6 text-base" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{moving ? t('Change booking') : payAtVenue ? t('Book') : t('Continue to pay')}</Button>
            ) : (
              <Link className={cn(buttonVariants(), 'h-12 rounded-xl px-6 text-base text-primary-foreground no-underline')} href={`/sign-in?back=${encodeURIComponent(`/v/${slug}?day=${day}`)}`}>{t('Sign in to book')}</Link>
            )}
          </div>
        </form>
      )}
      {!sim && state.error && <p className="m-0 border-t px-6 py-3 text-sm text-destructive">{state.error}</p>}
    </>
  );
}

function WaitBar({ slug, day, startMin, on, signedIn, close }: { slug: string; day: string; startMin: number; on: boolean; signedIn: boolean; close: () => void }) {
  const t = useT();
  const [state, action, pending] = useActionState(setWaiting.bind(null, slug, day, startMin, !on), {});
  return (
    <form className="rise sticky bottom-0 z-40 -mx-4 mt-3 flex flex-col gap-3 border-t bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] sm:-mx-6 sm:flex-row sm:items-center sm:justify-between sm:px-6" action={action}>
      <div aria-live="polite" className="leading-snug">
        <span className="block font-semibold">{dayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' }, t.locale)}, {hhmm(startMin)}</span>
        <span className="block text-sm text-muted-foreground">{on ? t('We’ll email you if it frees up.') : t('All booked. Get an email if it frees up.')}</span>
        {state.error && <span className="block text-sm text-destructive">{state.error}</span>}
      </div>
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="link" className="text-foreground underline" onClick={close}>{t('Close')}</Button>
        {signedIn ? (
          <Button type="submit" variant={on ? 'outline' : 'default'} className="h-12 rounded-xl px-6 text-base" disabled={pending}>{pending && <Loader2 aria-hidden className="animate-spin" />}{on ? t('Leave the waiting list') : t('Join the waiting list')}</Button>
        ) : (
          <Link className={cn(buttonVariants(), 'h-12 rounded-xl px-6 text-base text-primary-foreground no-underline')} href={`/sign-in?back=${encodeURIComponent(`/v/${slug}?day=${day}`)}`}>{t('Sign in to join')}</Link>
        )}
      </div>
    </form>
  );
}
