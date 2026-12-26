import More from '@/components/more';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getT } from '@/lib/i18n/server';
import { offers } from '@/lib/staff';
import { dayLabel, euros } from '@/lib/time';
import { staffContext } from '../context';
import ActionForm from '../form';
import { Line, PageHead, Panel, Sheet } from '../ui';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ pack?: string; extra?: string; code?: string }> };

export default async function Offers({ params, searchParams }: Props) {
  const { slug } = await params;
  const query = await searchParams;
  const { venue, user, role } = await staffContext(slug);
  if (role !== 'owner') notFound();
  const data = await offers(venue, user.id);
  const t = await getT();

  const packFields = (p?: (typeof data.packs)[number]) => (
    <>
      <label>{t('Name')} <input name="name" defaultValue={p?.name} required /></label>
      <label>{t('Price (€)')} <input type="number" name="price" min={1} step="0.01" defaultValue={p && p.priceCents / 100} required /></label>
      <label>{t('Credit given (€)')} <input type="number" name="credit" min={1} step="0.01" defaultValue={p && p.creditCents / 100} required /></label>
      <label>{t('Days valid')} <input type="number" name="validDays" min={1} max={1095} defaultValue={p?.validDays ?? 365} required /></label>
      <span className="chips">{data.resources.map((r) => <label key={r.id}><input type="checkbox" name="resource" value={r.id} defaultChecked={p?.resourceIds?.includes(r.id)} />{r.name}</label>)}</span>
      <small>{t('No simulators ticked = valid on all.')}</small>
    </>
  );
  const addonFields = (a?: (typeof data.addons)[number]) => (
    <>
      <label>{t('Name')} <input name="name" defaultValue={a?.name} required /></label>
      <label>{t('Price per booking (€)')} <input type="number" name="price" min={0.01} step="0.01" defaultValue={a && a.priceCents / 100} required /></label>
    </>
  );

  const base = `/v/${slug}/manage/offers`;
  const pack = data.packs.find((p) => p.id === query.pack);
  const addon = data.addons.find((a) => a.id === query.extra);
  const code = data.codes.find((c) => c.id === query.code);
  const packText = (p: (typeof data.packs)[number]) => t('{price} gives {credit} of credit', { price: euros(p.priceCents, t.locale), credit: euros(p.creditCents, t.locale) });
  const discount = (c: (typeof data.codes)[number]) => (c.percent !== null ? `${c.percent}%` : euros(c.amountCents!, t.locale));
  const uses = (c: (typeof data.codes)[number]) => [
    c.maxUses === null ? t('used {count}', { count: c.used }) : t('used {count} of {max}', { count: c.used, max: c.maxUses }),
    c.expiresOn && t('until {date}', { date: dayLabel(c.expiresOn, { day: 'numeric', month: 'long', year: 'numeric' }, t.locale) }),
  ].filter(Boolean).join(', ');
  const add = (what: string, label: string) => <Link href={`${base}?${what}=new`} scroll={false}>{label}</Link>;
  const toggle = (op: string, id: string, active: boolean, on: string, off: string) => (
    <ActionForm key={String(active)} slug={slug} op={op} submit={active ? off : on} primary={false}>
      <input type="hidden" name="id" value={id} />
      {!active && <input type="hidden" name="active" value="on" />}
    </ActionForm>
  );

  return (
    <>
      <PageHead title={t('Offers')} />
      <div className="panels">
        <Panel title={t('Credit packs')} action={add('pack', t('Add pack'))}>
          {data.packs.filter((p) => p.active).map((p) => (
            <Line key={p.id} href={`${base}?pack=${p.id}`} title={p.name} sub={`${packText(p)}`} />
          ))}
          {data.packs.some((p) => !p.active) && (
            <More label={t('Withdrawn ({count})', { count: data.packs.filter((p) => !p.active).length })}>
              <div className="w-full">
          {data.packs.filter((p) => !p.active).map((p) => (
            <Line key={p.id} href={`${base}?pack=${p.id}`} title={p.name} muted sub={`${packText(p)}`} />
          ))}
              </div>
            </More>
          )}
        </Panel>
        <Panel title={t('Booking extras')} action={add('extra', t('Add extra'))}>
          {data.addons.filter((a) => a.active).map((a) => (
            <Line key={a.id} href={`${base}?extra=${a.id}`} title={a.name} sub={`${euros(a.priceCents, t.locale)}`} />
          ))}
          {data.addons.some((a) => !a.active) && (
            <More label={t('Withdrawn ({count})', { count: data.addons.filter((a) => !a.active).length })}>
              <div className="w-full">
          {data.addons.filter((a) => !a.active).map((a) => (
            <Line key={a.id} href={`${base}?extra=${a.id}`} title={a.name} muted sub={`${euros(a.priceCents, t.locale)}`} />
          ))}
              </div>
            </More>
          )}
        </Panel>
        <Panel title={t('Discount codes')} action={add('code', t('Add code'))}>
          {data.codes.filter((c) => c.active).map((c) => (
            <Line key={c.id} href={`${base}?code=${c.id}`} title={c.code} sub={`${discount(c)}, ${uses(c)}`} />
          ))}
          {data.codes.some((c) => !c.active) && (
            <More label={t('Inactive ({count})', { count: data.codes.filter((c) => !c.active).length })}>
              <div className="w-full">
          {data.codes.filter((c) => !c.active).map((c) => (
            <Line key={c.id} href={`${base}?code=${c.id}`} title={c.code} muted sub={`${discount(c)}, ${uses(c)}`} />
          ))}
              </div>
            </More>
          )}
        </Panel>
      </div>

      {(pack || query.pack === 'new') && (
        <Sheet key={query.pack} t={t} close={base} title={pack?.name ?? t('Add pack')}>
          <ActionForm slug={slug} op="addPack" submit={pack ? t('Save changes') : t('Add pack')} className="stack">
            {pack && <input type="hidden" name="id" value={pack.id} />}
            {packFields(pack)}
          </ActionForm>
          {pack && toggle('togglePack', pack.id, pack.active, t('Sell again'), t('Stop selling'))}
        </Sheet>
      )}
      {(addon || query.extra === 'new') && (
        <Sheet key={query.extra} t={t} close={base} title={addon?.name ?? t('Add extra')}>
          <ActionForm slug={slug} op="addAddon" submit={addon ? t('Save changes') : t('Add extra')} className="stack">
            {addon && <input type="hidden" name="id" value={addon.id} />}
            {addonFields(addon)}
          </ActionForm>
          {addon && toggle('toggleAddon', addon.id, addon.active, t('Offer again'), t('Withdraw'))}
        </Sheet>
      )}
      {code && (
        <Sheet key={code.id} t={t} close={base} title={code.code}>
          <p className="m-0">{discount(code)}<br />{uses(code)}{!code.active && ` ${t('(inactive)')}`}</p>
          {toggle('toggleCode', code.id, code.active, t('Activate'), t('Deactivate'))}
        </Sheet>
      )}
      {query.code === 'new' && (
        <Sheet t={t} close={base} title={t('Add code')}>
          <ActionForm slug={slug} op="addCode" submit={t('Add code')} className="stack">
            <label>{t('Code')} <input name="code" required /></label>
            <span className="grid grid-cols-[1fr_5rem] items-end gap-2">
              <label>{t('Discount')} <input type="number" name="value" min={1} step="0.01" required /></label>
              <select name="kind" aria-label={t('Discount type')}><option value="percent">%</option><option value="amount">€</option></select>
            </span>
            <label>{t('Last day')} <input type="date" name="expiresOn" /></label>
            <label>{t('Maximum uses')} <input type="number" name="maxUses" min={1} /></label>
          </ActionForm>
        </Sheet>
      )}
    </>
  );
}
