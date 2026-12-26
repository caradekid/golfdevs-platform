import Shell from '@/components/shell';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import LanguageSelect from '@/components/language-select';
import More from '@/components/more';
import { Button, buttonVariants } from '@/components/ui/button';
import { deletionCheck } from '@/lib/account';
import { connectedApps } from '@/lib/apps';
import { auth } from '@/lib/auth';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { euros } from '@/lib/time';
import { cn } from '@/lib/utils';
import { currentUser } from '@/lib/venue';
import { removePasskey, unlink } from './actions';
import { blockerText } from './blockers';
import DeleteForm from './delete-form';
import CreatePasskey from './passkeys';

export default async function Account() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?back=/account');
  const { blockers, balanceCents } = await deletionCheck(user.id);
  const apps = await connectedApps(user.id);
  const keys = await auth.api.listPasskeys({ headers: await headers() });
  const t = await getT();

  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('Your data')}>
      <p className="-mt-3 mb-4 break-all text-muted-foreground">{user.email}</p>
      <article className="rounded-2xl border px-4">
        <div className="flex flex-col items-start gap-3 py-4">
          <a className={cn(buttonVariants({ variant: 'outline' }), 'h-11 rounded-xl px-5 text-foreground no-underline')} href="/account/data" download>{t('Download my data')}</a>
        </div>
        <More label={keys.length > 0 ? t('Passkeys ({count})', { count: keys.length }) : t('Passkeys')}>
          <p className="m-0 text-muted-foreground">{t('Sign in with your fingerprint, face or screen lock. The email link keeps working.')}</p>
          {keys.map((k) => (
            <form key={k.id} action={removePasskey.bind(null, k.id)} className="m-0 flex w-full items-center justify-between gap-3 border-b pb-3 last:border-0">
              <span className="min-w-0 break-words">
                {k.name || t('Passkey')}
                <span className="block text-muted-foreground">{t('since {date}', { date: new Date(k.createdAt).toLocaleDateString(INTL[t.locale]) })}</span>
              </span>
              <Button type="submit" variant="outline" className="h-10 rounded-xl px-4">{t('Remove passkey')}</Button>
            </form>
          ))}
          <CreatePasskey />
        </More>
        {apps.length > 0 && (
          <More label={t('Connected apps ({count})', { count: apps.length })}>
            {apps.map((a) => (
              <form key={a.clientId} action={unlink.bind(null, a.clientId)} className="m-0 flex w-full items-center justify-between gap-3 border-b pb-3 last:border-0">
                <span className="min-w-0 break-words">
                  {a.name || t('App')}
                  <span className="block text-muted-foreground">{a.scopes.includes('mcp:write') ? t('reads and changes') : t('read only')}, {t('since {date}', { date: a.since.toLocaleDateString(INTL[t.locale]) })}</span>
                </span>
                <Button type="submit" variant="outline" className="h-10 rounded-xl px-4">{t('Disconnect')}</Button>
              </form>
            ))}
          </More>
        )}
        <More label={t('Delete my account')}>
          <p className="m-0 text-muted-foreground">{t('Your email, name, sessions and passkeys are deleted. Bookings and payments are kept without your name, for accounting.')}</p>
          {blockers.length > 0
            ? <ul className="m-0 pl-5">{blockers.map((b) => <li key={b}>{blockerText(t, b)}</li>)}</ul>
            : <DeleteForm balance={balanceCents > 0 ? euros(balanceCents, t.locale) : undefined} />}
        </More>
      </article>
      <p className="mt-6 text-center text-sm"><Link href="/privacy" className="mr-4">{t('How we use your data')}</Link><Link href="/terms">{t('Terms of use')}</Link></p>
      <div className="mt-2 flex justify-center"><LanguageSelect className="text-sm text-muted-foreground" /></div>
    </Shell>
  );
}
