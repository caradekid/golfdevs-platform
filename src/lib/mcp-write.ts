import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { booking, closure, proposal, resource, user, venue } from '@/db/schema';
import { asAssistant, withVenue } from '@/db/tenant';
import { BookingError, type Venue } from './bookings';
import { ASSISTANT_OFF, customer, mine, validDay } from './mcp-data';
import { bookedMail, cancelledMail, movedMail, venueUrl, when } from './notify';
import { tellWaiting } from './waiting';
import { addClosure, as, checkNoMoney, emailOf, removeClosure, staffBook, staffCancel, staffMove, team } from './staff';
import { allow } from './throttle';
import { zonedToUtc } from './time';

/**
 * Changes an assistant can ask for on behalf of a team member. The assistant only proposes them: they happen
 * when someone on the team approves them, through the same operations as the website. They never refund money.
 */

export type Change = 'book' | 'move' | 'cancel' | 'close_day' | 'reopen_day';
type Actor = { userId: string; app: { id: string; name: string } };
type Args = Record<string, unknown>;
/** What the team is shown about a proposal, besides the kind of change. Times are ISO, names as stored. */
export type Details = {
  sim?: string; at?: string; who?: string; players?: number; minutes?: number; day?: string; reason?: string;
  from?: { sim: string; at: string; who: string };
};

const LASTS = 24 * 60 * 60_000;
const MOST = 20;
export const lapsed = (now: Date) => new Date(now.getTime() - LASTS);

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
  const shown = { sim: found.sim, at: found.startsAt.toISOString(), who: customer(found.name) };
  return { ...found, shown, label: `${found.sim}, ${when(v, found.startsAt)}, for ${shown.who}` };
}

/** What would happen, and how to do it. `by` is whoever's permissions and name it happens under. */
async function plan(by: string, v: Venue, change: Change, args: Args, now: Date): Promise<{ summary: string; details: Details; run: () => Promise<unknown> }> {
  if (change === 'book') {
    const day = validDay(v, text(args.day), now);
    const sim = await simulator(v, text(args.simulator));
    const startMin = minutes(args.time);
    const slots = Number(args.slots ?? 1);
    const players = Number(args.players);
    const who = { email: emailOf(text(args.customer_email)), name: text(args.customer_name) };
    return {
      details: { sim: sim.name, at: zonedToUtc(day, startMin, v.timezone).toISOString(), who: who.email, players, minutes: slots * v.slotMinutes },
      summary: `Book ${sim.name}, ${when(v, zonedToUtc(day, startMin, v.timezone))}, ${slots * v.slotMinutes} min, ${players} player(s), for ${who.email}. It stays unpaid, to be collected at the venue, and they are told by email.`,
      run: async () => {
        const made = await staffBook(v, by, who, { resourceId: sim.id, day, startMin, slots, players }, now, 'later');
        await bookedMail(v, who.email, made);
      },
    };
  }
  if (change === 'move') {
    const old = await existing(v, text(args.booking));
    const day = validDay(v, text(args.day), now);
    const startMin = minutes(args.time);
    const sim = text(args.simulator) ? await simulator(v, text(args.simulator)) : { id: old.resourceId, name: old.sim };
    return {
      details: { sim: sim.name, at: zonedToUtc(day, startMin, v.timezone).toISOString(), from: old.shown },
      summary: `Move the booking (${old.label}) to ${sim.name}, ${when(v, zonedToUtc(day, startMin, v.timezone))}. The customer is told by email.`,
      run: async () => {
        const moved = await staffMove(v, by, old.id, { resourceId: sim.id, day, startMin }, now);
        await movedMail(v, moved);
        await tellWaiting(v);
      },
    };
  }
  if (change === 'cancel') {
    const old = await existing(v, text(args.booking));
    await checkNoMoney(v, by, old.id);
    return {
      details: { from: old.shown },
      summary: `Cancel the booking: ${old.label}. The customer is told by email.`,
      run: async () => {
        await cancelledMail(v, await staffCancel(v, by, old.id, now, { noMoney: true }));
        await tellWaiting(v);
      },
    };
  }
  const day = validDay(v, text(args.day), now);
  if (change === 'close_day') {
    const reason = text(args.reason).slice(0, 100);
    return {
      details: { day, reason },
      summary: `Close ${v.name} on ${day}${reason ? ` (${reason})` : ''}: nobody will be able to book that day.`,
      run: async () => {
        await addClosure(v, by, day, reason);
      },
    };
  }
  const [closed] = await withVenue(v.id, (tx) => tx.select().from(closure).where(eq(closure.day, day)));
  if (!closed) throw new BookingError('That day is not closed');
  return {
    details: { day, reason: closed.reason },
    summary: `Reopen ${v.name} on ${day} (currently closed: ${closed.reason}).`,
    run: async () => {
      await removeClosure(v, by, closed.id);
    },
  };
}

// The same request made twice is one proposal
const key = (args: Args) => JSON.stringify(Object.entries(args).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)));

export async function change(actor: Actor, name: Change, args: Args, now = new Date()) {
  const { venue: v } = await mine(actor.userId, text(args.venue));
  const { summary, details } = await plan(actor.userId, v, name, args, now);
  if (!(await allow(`mcp-changes:${actor.userId}`, 30))) throw new BookingError('Too many changes in a row: wait a few minutes');
  await as(v, actor.userId, team, async (tx) => {
    // One at a time per person, so that the limit and the repeats hold
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`proposal:${v.id}:${actor.userId}`}))`);
    const mineNow = await tx.select().from(proposal).where(and(eq(proposal.userId, actor.userId), gt(proposal.createdAt, lapsed(now))));
    if (mineNow.some((p) => p.change === name && p.app === actor.app.name && key(p.args) === key(args))) return;
    if (mineNow.length >= MOST) throw new BookingError('There are too many changes waiting: approve or discard some first');
    await tx.insert(proposal).values({ venueId: v.id, userId: actor.userId, app: actor.app.name, change: name, args, details, createdAt: now });
  });
  return {
    not_done: true,
    summary,
    next: `Nothing has changed yet. Someone on the team has to approve it within 24 hours at ${venueUrl(v, '/manage/approvals')}. Tell the person.`,
  };
}

const waitingFor = (now: Date, id: string) => and(eq(proposal.id, id), gt(proposal.createdAt, lapsed(now)));
const GONE = 'That change is no longer waiting';

/** What is waiting for a yes, oldest first. */
export const proposals = (v: Venue, actorId: string, now = new Date()) => as(v, actorId, team, (tx) =>
  tx.select({ id: proposal.id, change: proposal.change, details: proposal.details, app: proposal.app, email: user.email, name: user.name, createdAt: proposal.createdAt })
    .from(proposal).innerJoin(user, eq(user.id, proposal.userId)).where(gt(proposal.createdAt, lapsed(now))).orderBy(asc(proposal.createdAt)));

export async function discard(v: Venue, actorId: string, id: string, now = new Date()) {
  const gone = await as(v, actorId, team, (tx) => tx.delete(proposal).where(waitingFor(now, id)).returning({ id: proposal.id }));
  if (!gone.length) throw new BookingError(GONE);
}

/** Does what was proposed, checking it all again: things may have changed since it was asked for. */
export async function approve(v: Venue, actorId: string, id: string, now = new Date()) {
  const [current] = await db.select({ on: venue.assistant }).from(venue).where(eq(venue.id, v.id));
  if (!current?.on) throw new BookingError(ASSISTANT_OFF);
  // Taken out first, so that two clicks cannot do it twice
  const [taken] = await as(v, actorId, team, (tx) => tx.delete(proposal).where(waitingFor(now, id)).returning());
  if (!taken) throw new BookingError(GONE);
  try {
    const { run } = await plan(actorId, v, taken.change as Change, taken.args, now);
    await asAssistant(taken.app, run);
  } catch (error) {
    // Refused by the rules, so nothing was done: it stays, to be discarded
    if (error instanceof BookingError) await withVenue(v.id, (tx) => tx.insert(proposal).values(taken));
    throw error;
  }
}
