'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { dismissed, passkeys } from '@/lib/passkey-client';

// The name people will recognize it by later
const device = () => ['iPhone', 'iPad', 'Android', 'Mac', 'Windows', 'Linux'].find((d) => navigator.userAgent.includes(d));

export default function CreatePasskey() {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');

  async function create() {
    setPending(true);
    setProblem('');
    const result = await passkeys.passkey.addPasskey({ name: device() });
    setPending(false);
    if (!result.error) return router.refresh();
    const code = 'code' in result.error ? String(result.error.code) : '';
    if (dismissed(code)) return;
    // Adding a way into the account asks for a recent sign-in
    setProblem(code === 'SESSION_NOT_FRESH' ? t('Sign out and sign in again, then create the passkey.')
      : code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' ? t('This device already has a passkey.')
        : t('Couldn’t create the passkey. Try again.'));
  }

  return (
    <>
      <Button type="button" variant="outline" className="h-11 rounded-xl px-5" onClick={create} disabled={pending}>{t('Create passkey')}</Button>
      {problem && <span className="text-destructive" role="alert">{problem}</span>}
    </>
  );
}
