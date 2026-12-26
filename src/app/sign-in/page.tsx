import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { getT } from '@/lib/i18n/server';
import LanguageSelect from '@/components/language-select';
import PasskeySignIn from './passkey';
import Submit from './submit';

// Only paths on this site: a link must not send people elsewhere after signing in
const internal = (value: unknown) => (typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/');

async function send(form: FormData) {
  'use server';
  const email = String(form.get('email') ?? '').trim();
  if (!email) return;
  await auth.api.signInMagicLink({ body: { email, callbackURL: internal(form.get('back')) }, headers: await headers() });
  redirect('/sign-in?sent=1');
}
import { hasMail } from '@/lib/env';

// When arriving from connecting an app, resume that request after signing in
function resume(params: Record<string, string | undefined>) {
  if (!params.client_id || !params.sig) return null;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && !(key === 'prompt' && value === 'login') && key !== 'sig' && key !== 'exp' && !key.startsWith('ba_')) query.set(key, value);
  }
  return `/api/auth/oauth2/authorize?${query}`;
}

export default async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { sent, back } = params;
  const t = await getT();
  const target = resume(params) ?? internal(back);
  return (
    <main className="fade-in mx-auto flex min-h-dvh max-w-sm flex-col px-4 pt-10 pb-8 sm:justify-center sm:pt-0 sm:pb-24">
      {sent ? (
        <>
          <h1 className="m-0 mb-2 text-2xl font-semibold">{t('Check your email')}</h1>
          <p className="m-0 mb-6 text-muted-foreground">{t('We’ve sent you a sign-in link. It expires in 5 minutes. If it doesn’t arrive, wait a few minutes before asking for another.')}</p>
          {/* No real emails are sent locally */}
          {!hasMail() && (
            <p className="m-0 mb-6 rounded-xl bg-muted px-4 py-3 text-sm">{t('Test version: the link is in the server console.')}</p>
          )}
          <p className="m-0 text-sm"><Link href="/sign-in">{t('Use another email')}</Link></p>
        </>
      ) : (
        <>
          <h1 className="m-0 mb-2 text-2xl font-semibold">{t('Sign in or sign up')}</h1>
          <p className="m-0 mb-6 text-muted-foreground">{t('No password: we email you a link.')}</p>
          <form action={send} className="m-0 flex flex-col gap-3">
            <input type="hidden" name="back" value={target} />
            <input type="email" name="email" required autoFocus autoComplete="email" placeholder={t('Your email')} aria-label={t('Email')} className="h-12 w-full" />
            <Submit />
          </form>
          <PasskeySignIn target={target} />
          <p className="mt-4 text-center text-sm"><Link href="/privacy" className="mr-4">{t('How we use your data')}</Link><Link href="/terms">{t('Terms of use')}</Link></p>
        </>
      )}
      <div className="mt-4 flex justify-center"><LanguageSelect className="text-sm text-muted-foreground" /></div>
    </main>
  );
}
