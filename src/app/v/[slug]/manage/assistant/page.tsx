import Link from 'next/link';
import More from '@/components/more';
import { getT } from '@/lib/i18n/server';
import { MCP_RESOURCE } from '@/lib/mcp-config';
import { staffContext } from '../context';
import ActionForm from '../form';
import Copy from './copy';

export default async function Assistant({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue, role } = await staffContext(slug);
  const t = await getT();
  // The link goes where the translation puts {page}
  const [before, after] = t('In {page}, under "Connected apps".').split('{page}');
  const local = ['localhost', '127.0.0.1'].includes(new URL(MCP_RESOURCE).hostname);
  return (
    <div className="column">
      <h1>{t('Connect your assistant')}</h1>
      <article className="card flex flex-col gap-3">
        <p className="m-0">{role === 'owner'
          ? t('Ask your assistant about the schedule and the figures, or get it to prepare bookings, moves and cancellations. When connecting, you choose whether it can propose changes.')
          : t('Ask your assistant about the schedule, or get it to prepare bookings, moves and cancellations. When connecting, you choose whether it can propose changes.')}</p>
        {venue.assistant ? (
          <>
            <ol className="m-0 list-decimal pl-5">
              <li>{t('Copy this address.')}</li>
              <li>{t('Add it to your assistant as an MCP server.')}</li>
              <li>{t('Sign in with your email and choose the permission.')}</li>
            </ol>
            <code className="block w-full rounded-xl bg-muted px-4 py-3 text-sm break-all select-all">{MCP_RESOURCE}</code>
            <Copy text={MCP_RESOURCE} />
            {local && <p className="m-0 text-sm text-muted-foreground">{t('Test version: it only connects from this computer.')}</p>}
          </>
        ) : (
          <p className="m-0 font-semibold">{role === 'owner'
            ? t('It is off: nothing from {venue} reaches any assistant.', { venue: venue.name })
            : t('It is off. Only the owner can turn it on.')}</p>
        )}
        {role === 'owner' && (
          <ActionForm slug={slug} op="assistant" submit={venue.assistant ? t('Turn off assistant') : t('Turn on assistant')} primary={!venue.assistant}>
            <input type="hidden" name="on" value={venue.assistant ? 'no' : 'yes'} />
          </ActionForm>
        )}
        <div className="w-full">
          {venue.assistant && (
            <More label={t('With Claude Code')}>
              <code className="block w-full break-all">claude mcp add --transport http golf {MCP_RESOURCE}</code>
              <code className="block w-full break-all">claude mcp login golf</code>
            </More>
          )}
          <More label={t('What it can see')}>
            <ul className="m-0 pl-5">
              <li>{t('Calendar and free slots, with player names.')}</li>
              {role === 'owner' && <li>{t('Revenue, occupancy and subscriptions for the month.')}</li>}
              <li>{t('Never email addresses.')}</li>
            </ul>
            <p className="m-0">{t('Whatever it reads goes to your assistant’s provider.')}</p>
          </More>
          <More label={t('What it can change')}>
            <ul className="m-0 pl-5">
              <li>{t('Book (left unpaid) and move.')}</li>
              <li>{t('Cancel unpaid bookings; paid ones on the website.')}</li>
              <li>{t('Close and reopen days.')}</li>
            </ul>
            <p className="m-0">{t('Nothing changes until someone on the team approves it under “Approvals”. The history shows which assistant asked.')}</p>
          </More>
          {venue.assistant && (
            <More label={t('Disconnect')}>
              <p className="m-0">{before}<Link href={`/v/${slug}/manage/account`}>{t('Your account')}</Link>{after}</p>
            </More>
          )}
        </div>
      </article>
    </div>
  );
}
