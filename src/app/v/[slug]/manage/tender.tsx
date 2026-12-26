import type { T } from '@/lib/i18n';
import { euros } from '@/lib/time';

/** How the money was taken at the desk, so the till adds up. With `credit`, their packs can pay first. */
export default function Tender({ t, credit = 0 }: { t: T; credit?: number }) {
  return (
    <>
      {credit > 0 && <label><input type="checkbox" name="credit" value="1" defaultChecked /> {t('Use their credit ({amount})', { amount: euros(credit, t.locale) })}</label>}
      <fieldset className="chips m-0 border-0 p-0">
        <legend className="sr-only">{t('Paid with')}</legend>
        <label><input type="radio" name="tender" value="cash" defaultChecked />{t('Cash')}</label>
        <label><input type="radio" name="tender" value="card" />{t('Card')}</label>
      </fieldset>
    </>
  );
}
