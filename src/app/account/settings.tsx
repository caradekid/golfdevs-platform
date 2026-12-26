import Link from 'next/link';
import { headers } from 'next/headers';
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
import { removePasskey, rename, signOut, signOutElsewhere, unlink } from './actions';
import { blockerText } from './blockers';
import DeleteForm from './delete-form';
import CreatePasskey from './passkeys';

/** Everything about your own account: the same for players and for the team. */
export default async function Settings({ user }: { user: { id: string; name: string; email: string } }) {
  const { blockers, balanceCents } = await deletionCheck(user.id);
  const apps = await connectedApps(user.id);
  const head = await headers();
  const keys = await auth.api.listPasskeys({ headers: head });
  const elsewhere = (await auth.api.listSessions({ headers: head })).length - 1;
  const t = await getT();

  return (
    <>
      <article className="rounded-2xl border px-4">
        <form action={rename} className="m-0 flex flex-col gap-1.5 border-b py-4 text-sm font-medium">
          <label htmlFor="account-name">{t('Name')}</label>
          <div className="flex gap-2">
            <input id="account-name" name="name" defaultValue={user.name} maxLength={60} autoComplete="name" className="min-w-0 flex-1" />
            <Button type="submit" className="h-auto rounded-xl px-5">{t('Save')}</Button>
          </div>
          <span className="pt-2">{t('Email')}</span>
          <span className="font-normal break-all text-muted-foreground">{user.email}</span>
        </form>
        <div className="flex items-center justify-between gap-3 py-2 text-sm font-medium">
          {t('Language')}
          <LanguageSelect className="text-sm" />
        </div>
      </article>
      <article className="mt-4 rounded-2xl border px-4">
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
        {elsewhere > 0 && (
          <More label={t('Other devices ({count})', { count: elsewhere })}>
            <form action={signOutElsewhere} className="m-0">
              <Button type="submit" variant="outline" className="h-11 rounded-xl px-5">{t('Sign out on other devices')}</Button>
            </form>
          </More>
        )}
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
        <More label={t('Your data')}>
          <a className={cn(buttonVariants({ variant: 'outline' }), 'h-11 rounded-xl px-5 text-foreground no-underline')} href="/account/data" download>{t('Download my data')}</a>
          <Link href="/privacy">{t('How we use your data')}</Link>
          <Link href="/terms">{t('Terms of use')}</Link>
        </More>
        <More label={t('Delete my account')}>
          <p className="m-0 text-muted-foreground">{t('Your email, name, sessions and passkeys are deleted. Bookings and payments are kept without your name, for accounting.')}</p>
          {blockers.length > 0
            ? <ul className="m-0 pl-5">{blockers.map((b) => <li key={b}>{blockerText(t, b)}</li>)}</ul>
            : <DeleteForm balance={balanceCents > 0 ? euros(balanceCents, t.locale) : undefined} />}
        </More>
      </article>
      <form action={signOut} className="m-0 mt-4">
        <Button type="submit" variant="outline" className="h-11 w-full rounded-xl">{t('Sign out')}</Button>
      </form>
    </>
  );
}
