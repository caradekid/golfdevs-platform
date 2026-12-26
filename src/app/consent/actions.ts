'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';

/** `scope` narrows what is granted; without it, everything requested. */
export async function answer(oauthQuery: string, accept: boolean, scope?: string) {
  const result = await auth.api.oauth2Consent({ body: { accept, oauth_query: oauthQuery, scope }, headers: await headers() });
  redirect(result.url);
}
