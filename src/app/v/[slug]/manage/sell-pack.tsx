import More from '@/components/more';
import type { T } from '@/lib/i18n';
import { euros } from '@/lib/time';
import ActionForm from './form';
import Tender from './tender';

/** Sells a pack at the desk. Without `customer`, asks who is buying. */
export default function SellPack({ slug, t, packs, customer, bare }: {
  slug: string; t: T; packs: { id: string; name: string; priceCents: number }[]; customer?: { name: string; email: string };
  /** Already inside its own panel: no need to fold it */
  bare?: boolean;
}) {
  if (!packs.length) return null;
  const form = (
      <ActionForm slug={slug} op="sellPack" submit={t('Sell pack')} primary={!!bare} className="stack">
        {customer ? (
          <>
            <input type="hidden" name="name" value={customer.name} />
            <input type="hidden" name="email" value={customer.email} />
          </>
        ) : (
          <>
            <input name="name" placeholder={t('Name')} aria-label={t('Name')} autoComplete="off" required />
            <input type="email" name="email" placeholder={t('Email')} aria-label={t('Email')} autoComplete="off" required />
          </>
        )}
        <select name="id" aria-label={t('Pack')}>{packs.map((p) => <option key={p.id} value={p.id}>{p.name}, {euros(p.priceCents, t.locale)}</option>)}</select>
        <Tender t={t} />
      </ActionForm>
  );
  return bare ? form : <More label={t('Sell pack')}>{form}</More>;
}
