import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import Link from 'next/link';
import CloseLink from '@/components/close-link';
import Pending from '@/components/pending';
import type { T } from '@/lib/i18n';

/* The pieces every management screen is made of, so they all start and line up the same way. */

/** Title on the left; what changes the view, and the one main action, on the right. */
export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="head">
      <h1>{title}</h1>
      {children && <div className="head-controls">{children}</div>}
    </header>
  );
}

/** Previous, what is shown, next. */
export function Stepper({ t, label, prev, next, today }: {
  t: T; label: string; prev: { href: string; label: string }; next: { href: string; label: string }; today?: string;
}) {
  return (
    <>
      {today && <Link className="btn" href={today}>{t('Today')}<Pending /></Link>}
      <div className="stepper">
        <Link className="step" href={prev.href} aria-label={prev.label}><ChevronLeft aria-hidden className="size-5" /><Pending /></Link>
        <strong className="first-letter:uppercase">{label}</strong>
        <Link className="step" href={next.href} aria-label={next.label}><ChevronRight aria-hidden className="size-5" /><Pending /></Link>
      </div>
    </>
  );
}

/** A panel: one subject, with its name and what can be added to it. */
export function Panel({ title, action, className = '', children }: { title?: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={`panel ${className}`}>
      {title && <div className="panel-head"><h2>{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

/** A row that opens its detail: the whole of it, with an arrow so that it shows. */
export function Line({ href, title, sub, value, muted }: { href: string; title: React.ReactNode; sub?: React.ReactNode; value?: React.ReactNode; muted?: boolean }) {
  return (
    <Link href={href} scroll={false} className={`line ${muted ? 'muted' : ''}`}>
      <span className="min-w-0 flex-1">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      {value && <span className="line-value">{value}</span>}
      <ChevronRight aria-hidden className="size-4 flex-none text-muted-foreground" />
    </Link>
  );
}

/** A figure that matters, on its own. */
export function Stat({ label, value, note, href }: { label: string; value: string; note?: React.ReactNode; href?: string }) {
  const content = <><small>{label}</small><strong>{value}</strong>{note && <small>{note}</small>}</>;
  return href ? <Link className="stat" href={href}>{content}</Link> : <div className="stat">{content}</div>;
}

/** Detail over the list, open while the address says so. */
export function Sheet({ t, close, title, children }: { t: T; close: string; title: string; children: React.ReactNode }) {
  return (
    <>
      <CloseLink className="backdrop" href={close} aria-hidden tabIndex={-1} />
      <section className="sheet flex flex-col gap-4" aria-label={title}>
        <CloseLink className="close" href={close} escape aria-label={t('Close')}><X aria-hidden className="size-5" /></CloseLink>
        <h2 className="!m-0 pr-10 !text-lg break-words">{title}</h2>
        {children}
      </section>
    </>
  );
}
