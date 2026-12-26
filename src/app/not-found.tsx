import Link from 'next/link';
import Shell from '@/components/shell';
import { buttonVariants } from '@/components/ui/button';
import { getT } from '@/lib/i18n/server';
import { cn } from '@/lib/utils';

export default async function NotFound() {
  const t = await getT();
  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('This page doesn’t exist')}>
      <p className="text-muted-foreground">{t('The link may be wrong, or you may not have access.')}</p>
      <Link className={cn(buttonVariants(), 'h-11 rounded-xl px-5 text-primary-foreground no-underline')} href="/">{t('See venues')}</Link>
    </Shell>
  );
}
