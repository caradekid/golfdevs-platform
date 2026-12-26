import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';

/** Back link, the same on every screen and easy to tap. */
export function Back({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="mb-2 -ml-1.5 inline-flex min-h-11 max-w-full items-center gap-0.5 pr-2 text-sm font-medium text-muted-foreground no-underline hover:text-foreground">
      <ChevronLeft aria-hidden className="size-5 flex-none" />
      <span className="truncate">{children}</span>
    </Link>
  );
}

/** Frame for simple screens: back and title. */
export default function Shell({ back, title, children }: { back: { href: string; label: string }; title: string; children: React.ReactNode }) {
  return (
    <main className="fade-in mx-auto max-w-md px-4 pt-3 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pt-8">
      <Back href={back.href}>{back.label}</Back>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
