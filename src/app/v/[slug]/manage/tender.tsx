import type { T } from '@/lib/i18n';

/** How the money was taken at the desk, so the till adds up. */
export default function Tender({ t }: { t: T }) {
  return (
    <fieldset className="chips m-0 border-0 p-0">
      <legend className="sr-only">{t('Paid with')}</legend>
      <label><input type="radio" name="tender" value="cash" defaultChecked />{t('Cash')}</label>
      <label><input type="radio" name="tender" value="card" />{t('Card')}</label>
    </fieldset>
  );
}
