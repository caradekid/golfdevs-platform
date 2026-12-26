import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

type Props = { href: string; logo: string; name: string; text: string; state?: string };

export default function Row({ href, logo, name, text, state }: Props) {
  return (
    <Link href={href} className="flex min-h-18 items-center gap-4 border-b py-3 text-foreground no-underline hover:bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo} alt="" width={40} height={40} className="size-10 flex-none rounded-lg" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{name}</span>
        <span className="text-sm text-muted-foreground">{text}</span>
      </span>
      {state && <span className="text-sm text-muted-foreground">{state}</span>}
      <ChevronRight aria-hidden className="size-4 flex-none text-muted-foreground" />
    </Link>
  );
}
