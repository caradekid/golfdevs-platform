'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { leave } from '@/lib/motion';

type Props = React.ComponentProps<typeof Link> & { href: string; escape?: boolean };

/** Closes a sheet: slides it out first, then navigates. Without JavaScript it is still a link. */
export default function CloseLink({ href, escape, ...props }: Props) {
  const router = useRouter();
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!escape) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) ref.current?.click(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [escape]);

  async function close(e: React.MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const side = matchMedia('(min-width: 768px)').matches;
    await leave([document.querySelector('.sheet'), document.querySelector('.backdrop')], (el) =>
      el.matches('.backdrop') ? { opacity: 0 } : { transform: side ? 'translateX(100%)' : 'translateY(100%)' });
    router.push(href, { scroll: false });
  }

  return <Link {...props} ref={ref} href={href} scroll={false} onClick={close} />;
}
