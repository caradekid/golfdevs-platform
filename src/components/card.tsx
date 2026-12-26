import { ChevronDown } from 'lucide-react';

type Props = { header: React.ReactNode; details?: React.ReactNode; children?: React.ReactNode };

/** A card whose whole top opens its details; actions stay in sight under it. */
export default function Card({ header, details, children }: Props) {
  return (
    <article className="rounded-2xl border leading-snug">
      {details ? (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-start justify-between gap-3 rounded-2xl p-4 transition-colors hover:bg-muted [&::-webkit-details-marker]:hidden">
            <div className="min-w-0">{header}</div>
            <ChevronDown aria-hidden className="size-4 flex-none text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="flex flex-col items-start gap-3 px-4 pt-1 pb-4 text-sm">{details}</div>
        </details>
      ) : <div className="p-4">{header}</div>}
      <div className="flex flex-col items-start gap-3 px-4 pb-4 empty:hidden">{children}</div>
    </article>
  );
}
