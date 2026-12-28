import Shell from '@/components/shell';
import Link from 'next/link';
import More from '@/components/more';
import { getT } from '@/lib/i18n/server';
import { legalOwner } from '@/lib/legal';

export const generateMetadata = async () => ({ title: (await getT())('Privacy') });

/** Draft to be reviewed by a professional. The owner comes from the environment. */
export default async function Privacy() {
  const t = await getT();
  const { owner, email } = legalOwner(t);
  // The part between ** is the link
  const [before, link, after] = t('You can **download your data or delete your account**. To correct it, object or restrict its use, write to {email}. You can also complain to the Spanish Data Protection Agency (AEPD).', { email }).split('**');
  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('Privacy')}>
      <p className="m-0 mb-4 rounded-xl bg-muted px-4 py-3 text-sm">{t('Draft: it still needs a professional review.')}</p>
      <p className="m-0 mb-4">{t('We use your email and bookings only so you can book, pay and manage your account. No advertising, no tracking.')}</p>
      <div className="border-b">
        <More label={t('Who is responsible')}>
          <p className="m-0">{t('For your bookings and everything you buy, the venue is responsible: the one named on the page where you book. Whoever runs this website processes that data on its behalf. For your account to sign in, the responsible is {owner}.', { owner })}</p>
        </More>
        <More label={t('What data and why')}>
          <ul className="m-0 pl-5">
            <li>{t('Email and name: to identify you and tell you about your bookings.')}</li>
            <li>{t('Bookings, packs, subscriptions, events and payments: to provide the service and keep accounts.')}</li>
            <li>{t('Your playing partner’s name, if you sign up as a pair.')}</li>
            <li>{t('Your mobile and notes, if the venue team adds them, to contact you and look after you.')}</li>
            <li>{t('Whether you turned up to your bookings, if the venue team records it.')}</li>
            <li>{t('IP address and browser of each session: security.')}</li>
            <li>{t('If you create a passkey, a key to check it and the device it was made on. Your fingerprint or face never leaves your device.')}</li>
          </ul>
          <p className="m-0">{t('The legal basis is our contract with you, accounting obligations and, for security, legitimate interest.')}</p>
        </More>
        <More label={t('How long')}>
          <p className="m-0">{t('Your account, until you delete it. Accounting records, for as long as the law requires 6 years, without your name if you have deleted your account.')}</p>
        </More>
        <More label={t('Who it is shared with')}>
          <p className="m-0">{t('When you pay online, you pay the venue through its own Stripe account. You type your card on Stripe’s page and this site never sees it.')}</p>
          <p className="m-0">{t('The venue team, and the providers that run the service: Vercel (hosting), Neon (database), Resend (email), Stripe (payments) and GitHub (encrypted backup copies). A venue may send its sales to its accounting tool, such as Holded, without your name or email. It is never sold.')}</p>
          <p className="m-0">{t('Some of them are in the United States, so data travels there with the safeguards European law requires (the EU-US Data Privacy Framework or standard contractual clauses).')}</p>
        </More>
        <More label={t('AI assistants')}>
          <p className="m-0">{t('If a venue turns assistants on, its team can connect one to check the calendar and figures. Your name and bookings may then reach the assistant’s provider. Your email is not sent.')}</p>
        </More>
        <More label={t('Cookies')}>
          <p className="m-0">{t('One to keep you signed in and, if you choose a language, one to remember it. No analytics or advertising cookies.')}</p>
        </More>
        <More label={t('Your rights')}>
          <p className="m-0">{before}<Link href="/account">{link}</Link>{after}</p>
        </More>
      </div>
      <p className="mt-6 text-center text-sm"><Link href="/terms">{t('Terms of use')}</Link></p>
    </Shell>
  );
}
