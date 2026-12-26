import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { booking, closure, resource, user } from '@/db/schema';
import { asAssistant, withVenue } from '@/db/tenant';
import { BookingError, type Venue } from './bookings';
import { customer, mine, validDay } from './mcp-data';
import { bookedMail, cancelledMail, movedMail, when } from './notify';
import { tellWaiting } from './waiting';
import { addClosure, checkNoMoney, removeClosure, staffBook, staffCancel, staffMove } from './staff';
import { allow } from './throttle';
import { zonedToUtc } from './time';

/**
 * Changes an assistant can make on behalf of a team member. They use the same
 * operations as the website, with its permissions and rules. They never refund money.
 */

export type Change = 'book' | 'move' | 'cancel' | 'close_day' | 'reopen_day';
type Actor = { userId: string; app: { id: string; name: string } };
type Args = Record<string, unknown>;

const STEP = 5 * 60_000;

// The code ties the "yes" to that exact change, person and app, for 5 to 10 minutes
function code(actor: Actor, change: Change, args: Args, step: number) {
  const { code: _, ...rest } = args;
  const same = Object.entries(rest).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b));
  return createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(JSON.stringify([actor.userId, actor.app.id, change, same, step])).digest('hex').slice(0, 12);
}

const confirms = (actor: Actor, change: Change, args: Args, given: string, now: Date) => {
  const step = Math.floor(now.getTime() / STEP);
  // Only digits and letters a to f: other characters would make the comparison throw
  return /^[0-9a-f]{12}$/.test(given) && [step, step - 1].some((s) => timingSafeEqual(Buffer.from(code(actor, change, args, s)), Buffer.from(given)));
};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

function minutes(value: unknown) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text(value));
  if (!match) throw new BookingError('The time goes as HH:MM');
  return Number(match[1]) * 60 + Number(match[2]);
}

async function simulator(v: Venue, name: string) {
  const all = await withVenue(v.id, (tx) => tx.select().from(resource).where(eq(resource.active, true)));
  const found = all.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new BookingError('There is no such simulator. There are: {names}', { names: all.map((r) => r.name).join(', ') });
  return found;
}

async function existing(v: Venue, id: string) {
  const [found] = /^[0-9a-f-]{36}$/i.test(id) ? await withVenue(v.id, (tx) =>
    tx.select({ id: booking.id, resourceId: booking.resourceId, startsAt: booking.startsAt, status: booking.status, name: user.name, sim: resource.name })
      .from(booking).innerJoin(user, eq(user.id, booking.userId)).innerJoin(resource, eq(resource.id, booking.resourceId))
      .where(and(eq(booking.id, id)))) : [];
  if (!found || found.status === 'cancelled') throw new BookingError('We could not find that booking');
  return { ...found, label: `${found.sim}, ${when(v, found.startsAt)}, for ${customer(found.name)}` };
}

/** What will happen, worded for the person to approve, and how to do it. */
async function plan(actor: Actor, v: Venue, change: Change, args: Args, now: Date): Promise<{ summary: string; run: () => Promise<string> }> {
  const by = actor.userId;
  if (change === 'book') {
    const day = validDay(v, text(args.day), now);
    const sim = await simulator(v, text(args.simulator));
    const startMin = minutes(args.time);
    const slots = Number(args.slots ?? 1);
    const players = Number(args.players);
    const who = { email: text(args.customer_email), name: text(args.customer_name) };
    return {
      summary: `Book ${sim.name}, ${when(v, zonedToUtc(day, startMin, v.timezone))}, ${slots * v.slotMinutes} min, ${players} player(s), for ${who.email}. It stays unpaid, to be collected at the venue, and they are told by email.`,
      run: async () => {
        const made = await staffBook(v, by, who, { resourceId: sim.id, day, startMin, slots, players }, now, 'later');
        await bookedMail(v, who.email, made);
        return `Booking made: ${made.resourceName}, ${when(v, made.startsAt)}.`;
      },
    };
  }
  if (change === 'move') {
    const old = await existing(v, text(args.booking));
    const day = validDay(v, text(args.day), now);
    const startMin = minutes(args.time);
    const sim = text(args.simulator) ? await simulator(v, text(args.simulator)) : { id: old.resourceId, name: old.sim };
    return {
      summary: `Move the booking (${old.label}) to ${sim.name}, ${when(v, zonedToUtc(day, startMin, v.timezone))}. The customer is told by email.`,
      run: async () => {
        const moved = await staffMove(v, by, old.id, { resourceId: sim.id, day, startMin }, now);
        await movedMail(v, moved);
        await tellWaiting(v);
        return `Moved to ${moved.resourceName}, ${when(v, moved.startsAt)}. The id is now ${moved.id}.`;
      },
    };
  }
  if (change === 'cancel') {
    const old = await existing(v, text(args.booking));
    await checkNoMoney(v, by, old.id);
    return {
      summary: `Cancel the booking: ${old.label}. The customer is told by email.`,
      run: async () => {
        await cancelledMail(v, await staffCancel(v, by, old.id, now, { noMoney: true }));
        await tellWaiting(v);
        return 'Booking cancelled.';
      },
    };
  }
  const day = validDay(v, text(args.day), now);
  if (change === 'close_day') {
    const reason = text(args.reason).slice(0, 100);
    return {
      summary: `Close ${v.name} on ${day}${reason ? ` (${reason})` : ''}: nobody will be able to book that day.`,
      run: async () => {
        await addClosure(v, by, day, reason);
        return `Closed on ${day}.`;
      },
    };
  }
  const [closed] = await withVenue(v.id, (tx) => tx.select().from(closure).where(eq(closure.day, day)));
  if (!closed) throw new BookingError('That day is not closed');
  return {
    summary: `Reopen ${v.name} on ${day} (currently closed: ${closed.reason}).`,
    run: async () => {
      await removeClosure(v, by, closed.id);
      return `Open on ${day}.`;
    },
  };
}

export async function change(actor: Actor, name: Change, args: Args, now = new Date()) {
  const { venue: v } = await mine(actor.userId, text(args.venue));
  const { summary, run } = await plan(actor, v, name, args, now);
  const given = text(args.code);
  if (!given) {
    return { not_done: true, summary, code: code(actor, name, args, Math.floor(now.getTime() / STEP)), next: 'Show the summary to the person. If they say yes, repeat the same call adding this code.' };
  }
  if (!confirms(actor, name, args, given, now)) throw new BookingError('That code is not valid for this change or has expired: ask for the summary again');
  if (!(await allow(`mcp-changes:${actor.userId}`, 30))) throw new BookingError('Too many changes in a row: wait a few minutes');
  return { done: await asAssistant(actor.app.name, run) };
}
