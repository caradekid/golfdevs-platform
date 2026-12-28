'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { BookingError } from '@/lib/bookings';
import { syncRefunds } from '@/lib/checkout';
import { calendarUrl } from '@/lib/calendar';
import { getT } from '@/lib/i18n/server';
import { bookedMail, cancelledMail, moneyBack, movedMail, payUrl, safeMail, venueUrl, when } from '@/lib/notify';
import { tellWaiting } from '@/lib/waiting';
import { connectStripe, disconnectStripe } from '@/lib/connect';
import * as clients from '@/lib/clients';
import { eventWhen } from '@/lib/event-text';
import * as events from '@/lib/events';
import { euros } from '@/lib/time';
import * as groups from '@/lib/groups';
import * as links from '@/lib/integrations';
import { approve, discard } from '@/lib/mcp-write';
import { sendSalesSoon } from '@/lib/send-sales';
import * as members from '@/lib/membership';
import * as staff from '@/lib/staff';
import { staffContext } from './context';

export type State = { error?: string; ok?: boolean; message?: string };

const text = (f: FormData, k: string) => String(f.get(k) ?? '');
const num = (f: FormData, k: string) => (text(f, k) === '' ? NaN : Number(text(f, k)));
const minutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};

/** Runs a team operation and returns the reason if it can't be done. */
export async function run(slug: string, op: string, _prev: State, f: FormData): Promise<State> {
  const { venue, user } = await staffContext(slug);
  const id = text(f, 'id');
  // "dur60", "grp2"… fields: empty ones don't count
  const table = (prefix: string) => [...f.keys()].filter((k) => k.startsWith(prefix) && text(f, k) !== '')
    .map((k) => [Number(k.slice(prefix.length)), Math.round(num(f, k) * 100)] as const);
  const request = () => ({
    resourceId: text(f, 'resourceId'), day: text(f, 'day'), startMin: num(f, 'startMin'),
    slots: num(f, 'slots'), players: num(f, 'players'),
  });
  const tender = () => (['cash', 'card'] as const).find((w) => w === text(f, 'tender') || w === text(f, 'pay'));
  let next: string | undefined;
  let message: string | undefined;
  try {
    switch (op) {
      case 'book': {
        const pay = text(f, 'pay') === 'link' ? 'link' : text(f, 'pay') === 'later' ? 'later' : 'venue';
        const made = await staff.staffBook(venue, user.id, { email: text(f, 'email'), name: text(f, 'name'), phone: text(f, 'phone') }, request(), new Date(), pay, tender());
        const link = pay === 'link' && made.paymentId ? payUrl(venue, made.paymentId) : undefined;
        await bookedMail(venue, text(f, 'email'), made, link);
        next = `/v/${slug}/manage?day=${text(f, 'day')}`;
        break;
      }
      case 'cancel': {
        await cancelledMail(venue, await staff.staffCancel(venue, user.id, id));
        await tellWaiting(venue);
        next = `/v/${slug}/manage?day=${text(f, 'day')}`;
        break;
      }
      case 'noShow':
        await staff.setNoShow(venue, user.id, id, text(f, 'value') === 'yes');
        break;
      case 'sellExtra':
        await staff.sellExtra(venue, user.id, id, text(f, 'addonId'), new Date(), tender());
        break;
      case 'sellPack': {
        const sold = await staff.sellPack(venue, user.id, { email: text(f, 'email'), name: text(f, 'name') }, id, new Date(), tender());
        await safeMail(sold.email, (t) => ({
          subject: t('Your pack at {venue}', { venue: venue.name }),
          venue: venue.name, title: t('Your pack is ready'),
          rows: [{ label: t('Pack'), value: sold.name }, { label: t('Credit'), value: euros(sold.creditCents, t.locale) }],
          text: [t('Sign in with this email to use it when you book.')],
          button: { label: t('Book'), url: venueUrl(venue) },
        }));
        break;
      }
      case 'contact':
        await clients.saveContact(venue, user.id, id, { note: text(f, 'note'), phone: text(f, 'phone') });
        break;
      case 'signup':
        await events.paySignup(venue, user.id, id, new Date(), tender());
        break;
      case 'paid':
        await staff.markPaid(venue, user.id, id, new Date(), tender(), text(f, 'credit') === '1');
        break;
      case 'move': {
        const to = { resourceId: text(f, 'resourceId'), day: text(f, 'day'), startMin: minutes(text(f, 'time')) };
        const moved = await staff.staffMove(venue, user.id, id, to);
        await movedMail(venue, moved);
        await tellWaiting(venue);
        next = `/v/${slug}/manage?day=${to.day}`;
        break;
      }
      case 'addPack':
        await staff.addPack(venue, user.id, {
          name: text(f, 'name'), priceCents: Math.round(num(f, 'price') * 100), creditCents: Math.round(num(f, 'credit') * 100),
          validDays: num(f, 'validDays'), resourceIds: f.getAll('resource').map(String),
        }, id || undefined);
        break;
      case 'addCode': {
        const percent = text(f, 'kind') === 'percent';
        await staff.addCode(venue, user.id, {
          code: text(f, 'code'), expiresOn: text(f, 'expiresOn'),
          percent: percent ? num(f, 'value') : undefined,
          amountCents: percent ? undefined : Math.round(num(f, 'value') * 100),
          maxUses: text(f, 'maxUses') ? num(f, 'maxUses') : undefined,
        });
        break;
      }
      case 'addAddon':
        await staff.addAddon(venue, user.id, text(f, 'name'), Math.round(num(f, 'price') * 100), id || undefined);
        break;
      case 'togglePack':
      case 'toggleCode':
      case 'toggleAddon':
        await staff.setOffer(venue, user.id, op === 'togglePack' ? 'pack' : op === 'toggleCode' ? 'code' : 'addon', id, f.get('active') === 'on');
        break;
      case 'assign':
        await members.assignMember(venue, user.id, text(f, 'email'), text(f, 'planId'), new Date(), tender());
        break;
      case 'endMember':
        await members.endMember(venue, user.id, id, f.get('leave') === 'on');
        break;
      case 'fee':
        await members.markFee(venue, user.id, id, new Date(), tender());
        break;
      case 'addPlan':
        await members.addPlan(venue, user.id, {
          name: text(f, 'name'), visibility: text(f, 'visibility'),
          priceCents: Math.round(num(f, 'price') * 100), includedHours: num(f, 'hours'),
          resourceIds: f.getAll('resource').map(String), discountPercent: num(f, 'discount'),
          guestCentsPerHour: Math.round(num(f, 'guest') * 100), weekdays: f.getAll('weekday').map(Number),
          fromMin: minutes(text(f, 'from')), toMin: minutes(text(f, 'to')) || 1440,
        }, id || undefined);
        break;
      case 'togglePlan':
        await members.setPlanActive(venue, user.id, id, f.get('active') === 'on');
        break;
      case 'addEvent': {
        const made = await events.createEvent(venue, user.id, {
          name: text(f, 'name'), description: text(f, 'description'), priceCents: Math.round(num(f, 'price') * 100),
          capacity: num(f, 'capacity'), perSignup: f.get('pairs') === 'on' ? 2 : 1, membersOnly: f.get('membersOnly') === 'on',
          location: text(f, 'location'), instructor: text(f, 'instructor'), startDay: text(f, 'day'), startMin: minutes(text(f, 'from')),
          endMin: minutes(text(f, 'to')) || 1440, weeks: num(f, 'weeks'), resourceIds: f.getAll('resource').map(String),
        }, f.get('force') === 'on');
        for (const c of made.cancelled) {
          await safeMail(c.email, (t) => ({
            subject: t('Your booking at {venue} has been cancelled', { venue: venue.name }),
            venue: venue.name, title: t('Your booking has been cancelled'), rows: [{ label: t('When'), value: when(venue, c.startsAt, t.locale) }],
            text: [t('The venue needs the simulator for an event.'), ...moneyBack(t, c.refunded, c.credited)],
            button: { label: t('Book another time'), url: venueUrl(venue) },
          }));
        }
        break;
      }
      case 'editEvent': {
        const { event, tell } = await events.updateEvent(venue, user.id, id, {
          name: text(f, 'name'), description: text(f, 'description'), priceCents: Math.round(num(f, 'price') * 100),
          capacity: num(f, 'capacity'), membersOnly: f.get('membersOnly') === 'on',
          location: text(f, 'location'), instructor: text(f, 'instructor'), startDay: text(f, 'day'), startMin: minutes(text(f, 'from')),
          endMin: minutes(text(f, 'to')) || 1440, weeks: num(f, 'weeks'), resourceIds: f.getAll('resource').map(String),
        });
        for (const email of tell) {
          await safeMail(email, (t) => ({
            subject: t('An event at {venue} has changed', { venue: venue.name }),
            venue: venue.name, title: t('An event you signed up for has changed'),
            rows: [{ label: t('Event'), value: event.name }, { label: t('When'), value: eventWhen(event, t) },
              ...(event.location ? [{ label: t('Where'), value: event.location }] : [])],
            button: { label: t('See events'), url: venueUrl(venue, '/events') },
          }));
        }
        await tellWaiting(venue);
        break;
      }
      case 'cancelEvent':
      case 'removeSignup': {
        const gone = op === 'cancelEvent'
          ? await events.cancelEvent(venue, user.id, id)
          : await events.removeSignup(venue, user.id, id);
        for (const g of gone) {
          await safeMail(g.email, (t) => ({
            subject: t('Sign-up cancelled at {venue}', { venue: venue.name }),
            venue: venue.name, title: t('Your sign-up is cancelled'), rows: [{ label: t('Event'), value: g.event }], text: moneyBack(t, g.refunded),
            button: { label: t('See events'), url: venueUrl(venue, '/events') },
          }));
        }
        break;
      }
      case 'series': {
        const pay = text(f, 'pay') === 'link' ? 'link' : 'venue';
        const made = await groups.staffSeries(venue, user.id, { email: text(f, 'email'), name: text(f, 'name') }, {
          resourceIds: f.getAll('resource').map(String), day: text(f, 'day'), startMin: minutes(text(f, 'time')),
          slots: num(f, 'slots'), players: num(f, 'players'), weeks: num(f, 'weeks'),
        }, new Date(), pay, tender());
        await safeMail(text(f, 'email'), (t) => ({
          subject: t('Bookings confirmed at {venue}', { venue: venue.name }),
          venue: venue.name, title: t('Your bookings are confirmed'),
          rows: made.map((b) => ({
            label: b.resourceName, value: when(venue, b.startsAt, t.locale),
            link: pay === 'link' && b.paymentId
              ? { label: t('Pay this booking'), url: payUrl(venue, b.paymentId) }
              : { label: t('Add to calendar'), url: calendarUrl(venue, b.id, t.locale) },
          })),
          button: { label: t('View my bookings'), url: venueUrl(venue, '/my-bookings') },
        }));
        next = `/v/${slug}/manage?day=${text(f, 'day')}`;
        break;
      }
      case 'cancelSeries': {
        const done = await groups.cancelSeries(venue, user.id, id);
        await safeMail(done.email, (t) => ({
          subject: t('Your bookings at {venue} have been cancelled', { venue: venue.name }),
          venue: venue.name, title: t('Your bookings have been cancelled'),
          text: [t('Bookings cancelled by the venue: {count}.', { count: done.count }), ...moneyBack(t, done.refunded, done.credited)],
          button: { label: t('Book another time'), url: venueUrl(venue) },
        }));
        next = `/v/${slug}/manage?day=${text(f, 'day')}`;
        break;
      }
      case 'connectIntegration':
        await links.connect(venue, user.id, id, text(f, 'key'), num(f, 'vat'));
        break;
      case 'disconnectIntegration':
        await links.disconnect(venue, user.id, id);
        break;
      case 'retrySale':
        await staff.requireOwner(venue, user.id);
        await links.sendSales(venue, id, new Date(), text(f, 'paymentId'));
        break;
      case 'disconnectStripe':
        await disconnectStripe(venue, user.id);
        break;
      case 'stripe':
        next = await connectStripe(venue, user.id, user.email);
        break;
      case 'rules':
        await staff.saveRules(venue, user.id, {
          name: text(f, 'name'), maxAdvanceDays: num(f, 'maxAdvanceDays'),
          maxActiveBookings: num(f, 'maxActiveBookings'), cancelNoticeHours: num(f, 'cancelNoticeHours'),
          payAtVenue: text(f, 'pay') === 'venue',
        });
        break;
      case 'assistant':
        await staff.saveAssistant(venue, user.id, text(f, 'on') === 'yes');
        break;
      case 'address':
        await staff.saveAddress(venue, user.id, text(f, 'address'));
        break;
      case 'resource':
        await staff.saveResource(venue, user.id, {
          id: id || undefined, name: text(f, 'name'), capacity: num(f, 'capacity'), active: f.get('active') === 'on',
          kind: text(f, 'kind') === 'shared_seat' ? 'shared_seat' : 'private',
          priceMode: text(f, 'priceMode') === 'per_player' ? 'per_player' : 'per_resource',
        });
        break;
      case 'addPrice':
        await staff.addPrice(venue, user.id, {
          resourceId: text(f, 'resourceId'), weekdays: f.getAll('weekday').map(Number),
          fromMin: minutes(text(f, 'from')), toMin: minutes(text(f, 'to')) || 1440,
          cents: text(f, 'euros') === '' ? undefined : Math.round(num(f, 'euros') * 100),
          durations: table('dur').map(([minutes, cents]) => ({ minutes, cents })),
          groups: table('grp').map(([players, cents]) => ({ players, cents })),
        });
        break;
      case 'removePrice':
        await staff.removePrice(venue, user.id, id);
        break;
      case 'hours':
        await staff.saveHours(venue, user.id, [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          range: f.get(`open${weekday}`) === 'on'
            ? [minutes(text(f, `from${weekday}`)), minutes(text(f, `to${weekday}`)) || 1440]
            : null,
        })));
        break;
      case 'addClosure':
        await staff.addClosure(venue, user.id, text(f, 'day'), text(f, 'reason'));
        break;
      case 'removeClosure':
        await staff.removeClosure(venue, user.id, id);
        break;
      case 'member':
        await staff.setMember(venue, user.id, text(f, 'email'), text(f, 'role') as staff.Role | 'player');
        break;
      case 'business':
        await staff.saveBusiness(venue, user.id, {
          legalName: text(f, 'legalName'), taxId: text(f, 'taxId'), legalAddress: text(f, 'legalAddress'), contactEmail: text(f, 'contactEmail'),
        });
        break;
      case 'importClients': {
        const { added, skipped } = await clients.importClients(venue, user.id, text(f, 'rows'));
        const t = await getT();
        message = [t('Clients imported: {count}', { count: added }), skipped ? t('Lines without a valid email: {count}', { count: skipped }) : ''].filter(Boolean).join('. ');
        break;
      }
      case 'approve':
        await approve(venue, user.id, id);
        break;
      case 'discard':
        await discard(venue, user.id, id);
        break;
      default:
        return { error: (await getT())('Unknown action') };
    }
  } catch (error) {
    if (error instanceof BookingError) return { error: (await getT())(error.english, error.vars) };
    throw error;
  }
  await syncRefunds(venue);
  sendSalesSoon(venue);
  revalidatePath(`/v/${slug}`, 'layout');
  if (next) redirect(next);
  return { ok: true, message };
}
