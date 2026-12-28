/**
 * History entries are stored in English (the oldest ones in Spanish) and translated when read.
 * Only what the app itself wrote is translated: names typed by the venue stay as they are.
 */
import { INTL, type T } from './i18n';
import { euros } from './time';

export const ACTIONS = [
  'Address changed', 'Assistant turned off', 'Assistant turned on', 'Attendance changed', 'Booking cancelled', 'Booking created', 'Business details changed',
  'Cancellation undone', 'Client details changed', 'Client note changed', 'Client note removed', 'Clients imported',
  'Closure added', 'Closure removed', 'Code changed', 'Code created', 'Collected at the venue', 'Event cancelled',
  'Event changed', 'Event created', 'Extra changed', 'Extra created', 'Extra sold', 'Fee collected at the venue',
  'Gift card sold', 'Group or series booking', 'Integration connected', 'Integration disconnected', 'Logo changed',
  'Logo removed', 'Membership cancellation requested', 'Membership ended', 'New subscriber', 'Opening hours changed',
  'Pack changed', 'Pack created', 'Pack sold', 'Pack sold at the venue', 'Payment received', 'Photo changed',
  'Photo removed', 'Plan changed', 'Plan created', 'Price added', 'Price deleted', 'Purchase withdrawn', 'Rules changed', 'Sign-up',
  'Sign-up paid', 'Sign-up removed', 'Simulator added', 'Simulator changed', 'Stripe account created', 'Stripe connected', 'Stripe disconnected',
  'Team changed', 'Venue created', 'Withdrawn from event',
] as const;
export type Action = (typeof ACTIONS)[number];

/** Names these actions had when they were written in Spanish, or before being renamed. */
const OLD: Record<string, Action> = {
  'Alta de socio': 'New subscriber', 'New member': 'New subscriber', 'Baja de evento': 'Withdrawn from event',
  'Baja de socio pedida': 'Membership cancellation requested', 'Baja deshecha': 'Cancellation undone',
  'Bono cambiado': 'Pack changed', 'Bono creado': 'Pack created', 'Bono vendido': 'Pack sold',
  'Cierre añadido': 'Closure added', 'Cierre quitado': 'Closure removed', 'Cobrado en el local': 'Collected at the venue',
  'Código cambiado': 'Code changed', 'Código creado': 'Code created', 'Cuota cobrada en el local': 'Fee collected at the venue',
  'Equipo cambiado': 'Team changed', 'Evento cancelado': 'Event cancelled', 'Evento creado': 'Event created',
  'Extra cambiado': 'Extra changed', 'Extra creado': 'Extra created', 'Horario cambiado': 'Opening hours changed',
  'Inscripción': 'Sign-up', 'Inscripción pagada': 'Sign-up paid', 'Inscripción quitada': 'Sign-up removed',
  'local creado': 'Venue created', 'Pago recibido': 'Payment received', 'Plan cambiado': 'Plan changed',
  'Plan creado': 'Plan created', 'Precio añadido': 'Price added', 'Precio borrado': 'Price deleted',
  'Reglas cambiadas': 'Rules changed', 'Reserva cancelada': 'Booking cancelled', 'Reserva creada': 'Booking created',
  'Reserva de grupo o serie': 'Group or series booking', 'Simulador añadido': 'Simulator added',
  'Simulador cambiado': 'Simulator changed', 'Tarjeta regalo vendida': 'Gift card sold',
};

/** Words the app writes as a whole detail, by action. */
const WORDS: Partial<Record<Action, Record<string, string>>> = {
  'Attendance changed': { 'did not turn up': 'Did not turn up', 'came': 'Came' },
  'Code changed': { enabled: 'Enabled', disabled: 'Disabled', activado: 'Enabled', desactivado: 'Disabled' },
  'Extra changed': { enabled: 'Enabled', disabled: 'Disabled', activado: 'Enabled', desactivado: 'Disabled' },
  'Pack changed': { enabled: 'Enabled', disabled: 'Disabled', activado: 'Enabled', desactivado: 'Disabled' },
  'Plan changed': { 'on sale': 'On sale', withdrawn: 'Withdrawn', 'a la venta': 'On sale', retirado: 'Withdrawn' },
  'Price added': { 'By table': 'By table', 'Por tabla': 'By table' },
};

const ROLES: Record<string, string> = { owner: 'Owner', staff: 'Staff', player: 'Player' };

// "€1,234.50", "1234,50 €" or "20.00 €": always two decimals, so the digits are the cents
const MONEY = String.raw`(?:€\d[\d,]*\.\d{2}|\d[\d.]*[.,]\d{2}\s€)`;
const re = (source: string, flags = '') => new RegExp(source.replaceAll('<€>', MONEY), flags);

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Sept: 8, Oct: 9, Nov: 10, Dec: 11,
  ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sept: 8, sep: 8, oct: 9, nov: 10, dic: 11,
};

export function historyEntry(stored: string, detail: string, t: T) {
  const action = OLD[stored] ?? (stored as Action);
  const money = (text: string) => euros(Number(text.replace(/\D/g, '')), t.locale);
  // The stored time is already the venue's, so it is read and written as UTC
  const date = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString(INTL[t.locale], { ...options, timeZone: 'UTC' });

  const rewrite = (): string => {
    const word = WORDS[action]?.[detail];
    if (word) return t(word);
    let m: RegExpMatchArray | null;
    switch (action) {
      case 'Booking created':
      case 'Booking cancelled': {
        m = detail.match(/^(.*), (\d{1,2}) (\p{L}+) (\d{4}), (\d{2}):(\d{2}) \((.*)\)(\. .*)?$/u);
        if (!m || !(m[3] in MONTHS)) return detail;
        const [, sim, day, month, year, hour, minute, who, rest = ''] = m;
        const when = date(Date.UTC(+year, MONTHS[month], +day, +hour, +minute), { dateStyle: 'medium', timeStyle: 'short' });
        const back = rest
          .replace(re('(?:Refund|Devolver) (<€>) (?:for extras at the venue|de extras en el local)'), (_, x) => t('Refund {amount} for extras at the venue', { amount: money(x) }))
          .replace(re('(?:Refund|Devolver) (<€>) (?:at the venue|en el local)'), (_, x) => t('Refund {amount} at the venue', { amount: money(x) }))
          .replace(re('(?:Refund|Devolver) (<€>) (?:to the card|a la tarjeta)'), (_, x) => t('Refund {amount} to the card', { amount: money(x) }))
          .replace(re('(<€>) returned to credit|Devueltos (<€>) al saldo'), (_, x, y) => t('{amount} returned to credit', { amount: money(x ?? y) }));
        return `${sim}, ${when} (${who})${back}`;
      }
      case 'Payment received': {
        m = detail.match(re('^(<€>)((?: \\+ .*?)?) \\(([^()]*(?:\\([^()]*\\))?)\\)$'));
        if (!m) return detail;
        const extras = m[2].split(' + ').map((part) => part
          .replace(/^(?:code|código) ([A-Z0-9]{3,20})$/, (_, code) => t('code {code}', { code }))
          .replace(re('^(<€>) (?:of credit|de saldo)$'), (_, x) => t('{amount} of credit', { amount: money(x) })));
        return `${money(m[1])}${extras.join(' + ')} (${m[3]})`;
      }
      case 'Sign-up paid':
        return detail.replace(re(': (<€>) (\\(.*\\))$'), (_, x, who) => `: ${money(x)} ${who}`);
      case 'Pack sold':
      case 'Gift card sold':
        return detail.replace(re('^(.*): (<€>) (?:of credit|de saldo)$'), (_, name: string, x) =>
          `${action === 'Gift card sold' ? t('Gift card') : name}: ${t('{amount} of credit', { amount: money(x) })}`);
      case 'Extra sold':
      case 'Purchase withdrawn':
        return detail.replace(re(': (<€>)$'), (_, x) => `: ${money(x)}`);
      case 'Collected at the venue':
      case 'Fee collected at the venue':
        return detail.replace(re('(<€>)( from credit)?', 'g'), (_, x, credit) =>
          credit ? t('{amount} from credit', { amount: money(x) }) : money(x));
      case 'Price added':
        return detail.replace(re('^<€>$'), money);
      case 'New subscriber':
        return detail.replace(re('^<€>$'), money)
          .replace(/: (.*), (?:paid at the venue|cobrado en el local)$/, (_, plan) => `: ${plan}, ${t('paid at the venue')}`);
      case 'Team changed':
        return detail.replace(/: (owner|staff|player)$/, (_, role) => `: ${t(ROLES[role])}`);
      case 'Event created':
        return detail.replace(/, (\d+) (?:bookings cancelled|reservas canceladas)$/, (_, count) => `, ${t('bookings cancelled: {count}', { count })}`);
      case 'Group or series booking':
        return detail.replace(/^(\d+) (?:bookings|reservas) /, (_, count) => `${t('Bookings: {count}', { count })} `);
      case 'Venue created':
        return detail.replace(/, (?:owner|dueño) (\S+)$/, (_, email) => `, ${t('owner: {email}', { email })}`);
      case 'Closure added':
        return /^\d{4}-\d{2}-\d{2}$/.test(detail) ? date(Date.parse(detail), { dateStyle: 'medium' }) : detail;
      default:
        return detail;
    }
  };

  return {
    action: t(action),
    // What stands in for an address: a client booked without one, or a deleted account
    detail: rewrite()
      .replace(/[\w-]+@no-email\.invalid/g, t('No email'))
      .replace(/\(\(deleted account\)\)|\(deleted account\)/g, (found) => (found.startsWith('((') ? `(${t('deleted account')})` : t('deleted account'))),
  };
}
