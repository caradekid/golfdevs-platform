import { ChevronDown } from 'lucide-react';

/** Progressive disclosure: whatever the current step doesn’t need stays one tap away. */
export default function More({ label, open, children }: { label: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="group border-t first:border-t-0" open={open}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col items-start gap-3 pb-4 text-sm">{children}</div>
    </details>
  );
}
