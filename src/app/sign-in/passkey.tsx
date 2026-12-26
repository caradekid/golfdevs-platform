'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { dismissed, passkeys } from '@/lib/passkey-client';

export default function PasskeySignIn({ target }: { target: string }) {
  const t = useT();
  const [supported, setSupported] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setSupported(!!window.PublicKeyCredential), []);
  if (!supported) return null;

  async function signIn() {
    setPending(true);
    setFailed(false);
    const { error } = await passkeys.signIn.passkey();
    // A full load: the page must be asked for again with the new session
    if (!error) return window.location.assign(target);
    setPending(false);
    setFailed(!dismissed('code' in error ? String(error.code) : undefined));
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <Button type="button" variant="outline" className="h-12 w-full rounded-xl text-base" onClick={signIn} disabled={pending}>{t('Sign in with a passkey')}</Button>
      {failed && <p className="m-0 text-sm text-destructive" role="alert">{t('That passkey didn’t work. Use the email link.')}</p>}
    </div>
  );
}
