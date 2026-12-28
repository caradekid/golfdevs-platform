import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { auth } from '@/lib/auth';
import { INTL } from '@/lib/i18n';
import { getT } from '@/lib/i18n/server';
import { MCP_WRITE_SCOPE } from '@/lib/mcp-config';
import { myVenues } from '@/lib/mcp-data';
import { currentUser } from '@/lib/venue';
import { answer } from './actions';

export const generateMetadata = async () => ({ title: (await getT())('Connect app') });

/** The part of a sentence between ** is shown in bold. */
const bold = (text: string) => text.split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

export default async function Consent({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) for (const v of [value].flat()) query.append(key, v);
  const oauthQuery = query.toString();
  const t = await getT();
  // Only requests signed by this server are shown: nobody can fake this screen
  if (!(await verifyOAuthQueryParams(oauthQuery, (await auth.$context).secret))) {
    return <main className="fade-in mx-auto max-w-sm px-4 py-10"><p>{t('This request has expired. Connect again from your app.')}</p></main>;
  }
  const user = await currentUser();
  if (!user) redirect(`/sign-in?${oauthQuery}`);
  const client = await auth.api.getOAuthClientPublic({ query: { client_id: query.get('client_id')! }, headers: await headers() });
  const team = await myVenues(user.id);
  const venues = team.filter((v) => v.venue.assistant);
  const asked = (query.get('scope') ?? '').split(' ');
  const wantsChanges = asked.includes(MCP_WRITE_SCOPE);
  const readOnly = asked.filter((s) => s !== MCP_WRITE_SCOPE).join(' ');
  const host = URL.canParse(query.get('redirect_uri') ?? '') ? new URL(query.get('redirect_uri')!).host : '';

  return (
    <main className="fade-in mx-auto max-w-sm px-4 py-10">
      <h1 className="m-0 mb-2 text-2xl font-semibold">{t('Connect “{app}”?', { app: client.client_name || t('an app') })}</h1>
      {venues.length === 0 ? (
        <p>{team.length === 0
          ? t('Only venue team members can connect apps, and {email} isn’t on any team.', { email: user.email })
          : t('The assistant is off at your venues. Only an owner can turn it on, under “Integrations”.')}</p>
      ) : (
        <>
          <p className="m-0 mb-1">{bold(t('It will be able to **read**:'))}</p>
          <ul className="m-0 mb-4 pl-5">
            <li>{t('The calendar and free slots, with player names.')}</li>
            {venues.some((v) => v.role === 'owner') && <li>{t('Revenue, occupancy and subscriptions.')}</li>}
          </ul>
          {wantsChanges && <p className="m-0 mb-4">{bold(t('It also asks to **book, move, cancel and close days**. Your players will be notified as usual.'))}</p>}
          <p className="m-0 mb-4 text-sm text-muted-foreground">{t('From {venues}. Whatever it reads reaches that app’s provider. You’ll return to {host}.', { venues: new Intl.ListFormat(INTL[t.locale]).format(venues.map((v) => v.venue.name)), host })}</p>
          <form className="m-0 flex flex-col gap-2">
            <Button type="submit" formAction={answer.bind(null, oauthQuery, true, wantsChanges ? readOnly : undefined)} className="h-12 rounded-xl text-base">{wantsChanges ? t('Read only') : t('Allow')}</Button>
            {wantsChanges && <Button type="submit" formAction={answer.bind(null, oauthQuery, true, undefined)} variant="outline" className="h-12 rounded-xl text-base">{t('Read and change')}</Button>}
            <Button type="submit" formAction={answer.bind(null, oauthQuery, false, undefined)} variant="outline" className="h-12 rounded-xl text-base">{t('Don’t allow')}</Button>
          </form>
          <p className="mt-4 text-sm text-muted-foreground">{t('You can disconnect it any time under “Your account”.')}</p>
        </>
      )}
    </main>
  );
}
