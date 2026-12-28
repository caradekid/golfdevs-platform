import Link from 'next/link';
import More from '@/components/more';
import Shell from '@/components/shell';
import { getT } from '@/lib/i18n/server';
import { legalOwner } from '@/lib/legal';

export const generateMetadata = async () => ({ title: (await getT())('Terms of use') });

/** Draft to be reviewed by a professional. The owner comes from the environment. */
export default async function Terms() {
  const t = await getT();
  const { owner, email } = legalOwner(t);
  return (
    <Shell back={{ href: '/', label: t('Venues') }} title={t('Terms of use')}>
      <p className="m-0 mb-4 rounded-xl bg-muted px-4 py-3 text-sm">{t('Draft: it still needs a professional review.')}</p>
      <div className="border-b">
        <More label={t('Who is who')}>
          <p className="m-0">{t('This website is run by {owner}. Each venue sets its prices and rules, and it is the venue that sells you its bookings, packs, subscriptions and events.', { owner })}</p>
        </More>
        <More label={t('Your account')}>
          <p className="m-0">{t('You sign in with a link sent to your email, so keep access to that email to yourself. You must be at least 18 years old to pay. You can delete your account at any time.')}</p>
        </More>
        <More label={t('Bookings and payment')}>
          <p className="m-0">{t('You pay online or at the venue. A booking waiting for online payment is held for 10 minutes and then released. Prices include VAT.')}</p>
        </More>
        <More label={t('Changes and cancellation')}>
          <p className="m-0">{t('You can change or cancel a booking, with a full refund, until the notice the venue asks for: usually 24 hours before. After that, or if you do not turn up, there is no refund. If the venue cancels, you get your money back.')}</p>
          <p className="m-0">{t('A booking for a given date has no 14-day right of withdrawal, as the law provides for leisure services.')}</p>
        </More>
        <More label={t('Events and lessons')}>
          <p className="m-0">{t('You can withdraw, with a refund, until the same notice before the first date.')}</p>
        </More>
        <More label={t('Subscriptions')}>
          <p className="m-0">{t('They are charged every month until you cancel. You can cancel at any time and keep the benefits until the end of the month already paid. If you subscribe online, you can also withdraw within 14 days with “Withdraw from contract here” at the foot of the venue page, and you get back what you have not used.')}</p>
        </More>
        <More label={t('Packs and gift cards')}>
          <p className="m-0">{t('Their credit can be used at the venue that sold it, for the time shown when you buy. A gift card belongs to whoever redeems its code. If you buy online, you can withdraw within 14 days with “Withdraw from contract here” at the foot of the venue page, and you get back the unused part. After that, credit is not refunded.')}</p>
        </More>
        <More label={t('Complaints')}>
          <p className="m-0">{t('Speak to the venue first; it has official complaint forms. You can also write to {email} or go to your consumer office. Spanish law applies, and you can go to the courts where you live.', { email })}</p>
        </More>
      </div>
      <p className="mt-6 text-center text-sm"><Link href="/privacy">{t('Privacy')}</Link></p>
    </Shell>
  );
}
