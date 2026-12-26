import Shell from '@/components/shell';
import Link from 'next/link';
import More from '@/components/more';
import { getT } from '@/lib/i18n/server';

export const generateMetadata = async () => ({ title: (await getT())('Privacy') });

/** Draft to be reviewed by a professional before publishing. Square brackets are missing details. */
export default async function Privacy() {
  const t = await getT();
  // The part between ** is the link
  const [before, link, after] = t('You can **download your data or delete your account**. To correct it, object or restrict its use, write to [email]. You can also complain to the Spanish Data Protection Agency (AEPD).').split('**');
  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('Privacy')}>
      <p className="m-0 mb-4 rounded-xl bg-muted px-4 py-3 text-sm">{t('Draft for the test version: it still needs review and the details in square brackets.')}</p>
      <p className="m-0 mb-4">{t('We use your email and bookings only so you can book, pay and manage your account. No advertising, no tracking.')}</p>
      <div className="border-b">
        <More label={t('Who is responsible')}>
          <p className="m-0">{t('The venue you book with: [legal name, tax ID, address and contact email]. Whoever runs this website processes the data on its behalf.')}</p>
        </More>
        <More label={t('What data and why')}>
          <ul className="m-0 pl-5">
            <li>{t('Email and name: to identify you and tell you about your bookings.')}</li>
            <li>{t('Bookings, packs, subscriptions, events and payments: to provide the service and keep accounts.')}</li>
            <li>{t('Your playing partner’s name, if you sign up as a pair.')}</li>
            <li>{t('Your mobile and notes, if the venue team adds them, to contact you and look after you.')}</li>
            <li>{t('Whether you turned up to your bookings, if the venue team records it.')}</li>
            <li>{t('IP address and browser of each session: security.')}</li>
          </ul>
          <p className="m-0">{t('The legal basis is our contract with you, accounting obligations and, for security, legitimate interest.')}</p>
        </More>
        <More label={t('How long')}>
          <p className="m-0">{t('Your account, until you delete it. Accounting records, for as long as the law requires [6 years, to be confirmed], without your name if you have deleted your account.')}</p>
        </More>
        <More label={t('Who it is shared with')}>
          <p className="m-0">{t('The venue team and the providers needed to run the service [hosting, email and payments, not yet contracted]. It is never sold.')}</p>
        </More>
        <More label={t('AI assistants')}>
          <p className="m-0">{t('The venue team can connect their assistant to check the calendar and figures. That means your name and bookings may reach the assistant’s provider. Your email is not sent.')}</p>
        </More>
        <More label={t('Cookies')}>
          <p className="m-0">{t('Only the one needed to keep you signed in. No analytics or advertising cookies.')}</p>
        </More>
        <More label={t('Your rights')}>
          <p className="m-0">{before}<Link href="/account">{link}</Link>{after}</p>
        </More>
      </div>
    </Shell>
  );
}
