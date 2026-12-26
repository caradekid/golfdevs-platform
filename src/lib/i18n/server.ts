import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { COOKIE, pickLocale, translator } from '.';

/** The translator for the request being served. */
export const getT = cache(async () => translator(pickLocale((await cookies()).get(COOKIE)?.value, (await headers()).get('accept-language'))));

/** The same, from a request's headers. */
export function localeOfHeaders(h: Headers | undefined | null) {
  const choice = h?.get('cookie')?.match(/(?:^|;\s*)locale=([a-z]{2})/)?.[1];
  return pickLocale(choice, h?.get('accept-language'));
}
