import { describe, expect, it } from 'vitest';
import { ACTIONS, historyEntry } from '@/lib/history';
import { MESSAGES, translator } from '@/lib/i18n';

const es = translator('es');
const detail = (action: string, stored: string, t = es) => historyEntry(action, stored, t).detail.replace(/\s/g, ' ');

describe('history in the reader’s language', () => {
  it('has a translation for every action', () => {
    expect(ACTIONS.filter((a) => !MESSAGES[a])).toEqual([]);
  });

  it('translates bookings, with their date and refunds', () => {
    const stored = 'Bay 1, 29 Dec 2026, 12:00 (ana@example.com). Refund €12.00 at the venue';
    expect(historyEntry('Booking cancelled', stored, es).action).toBe('Reserva cancelada');
    expect(detail('Booking cancelled', stored)).toBe('Bay 1, 29 dic 2026, 12:00 (ana@example.com). Devolver 12,00 € en el local');
    expect(detail('Booking created', 'Bay 1, 5 Sept 2026, 16:00 (ana@example.com)', translator('ca'))).toMatch(/^Bay 1, 5 .*2026.*16:00 \(ana@example\.com\)$/);
    expect(detail('Booking cancelled', stored, translator('en'))).toBe(stored);
  });

  it('translates money and what goes with it', () => {
    expect(detail('Collected at the venue', '€12.00, €5.00 from credit')).toBe('12,00 €, 5,00 € del saldo');
    expect(detail('Payment received', '€8.00 + Club hire + code SUMMER5 + €16.20 of credit (ana@example.com)'))
      .toBe('8,00 € + Club hire + código SUMMER5 + 16,20 € de saldo (ana@example.com)');
    expect(detail('Gift card sold', 'Gift card: €50.00 of credit')).toBe('Tarjeta regalo: 50,00 € de saldo');
    expect(detail('New subscriber', 'ana@example.com: Night, paid at the venue')).toBe('ana@example.com: Night, pagado en el local');
  });

  it('reads the entries stored in Spanish too', () => {
    const galician = translator('gl');
    expect(historyEntry('Reserva creada', 'Bay 1, 28 dic 2026, 13:00 (ana@example.com)', translator('en'))).toEqual({
      action: 'Booking created', detail: 'Bay 1, 28 Dec 2026, 13:00 (ana@example.com)',
    });
    expect(detail('Cobrado en el local', '12,00 €', translator('en'))).toBe('€12.00');
    expect(historyEntry('Bono cambiado', 'desactivado', galician)).toEqual({ action: 'Bono cambiado', detail: 'Desactivado' });
  });

  it('leaves what the venue typed as it is', () => {
    expect(detail('Event changed', 'came')).toBe('came');
    expect(detail('Pack changed', 'Pack €20.00 of credit')).toBe('Pack €20.00 of credit');
  });

  it('says when there is no address or the account is gone', () => {
    expect(detail('Booking created', 'Bay 1, 29 Dec 2026, 12:00 ((deleted account))')).toBe('Bay 1, 29 dic 2026, 12:00 (cuenta eliminada)');
    expect(detail('Client details changed', 'a1-b2@no-email.invalid')).toBe('Sin correo');
  });
});
